"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, logAdminAction } from "@/utils/admin";
import { dbErrorMessage } from "@/utils/db-errors";
import { templateHash } from "@/utils/hub/mail/hash";
import { applyDailyCap, planBatch, type PlanOrg } from "@/utils/hub/mail/planner";

// Mail merge: turn a template and a list of organizations into queued messages. This is the ONE place a batch is made.
// Every Email button in the hub (Partners, an org page, Schedule) ends up here, so there is one log.
//
// It makes NO Gmail drafts itself and sends nothing. It writes `messages` rows: queued (the Apps Script mailer will make a
// Gmail draft, then Jay reads and sends it), skipped (a rule said no), or blocked (lint or an unfilled token). Skipped and
// blocked rows are kept so the log shows why an org got nothing. RLS (is_admin) is the access control.

const DENIED = "Your staff access couldn't be confirmed. Log in again.";
const UUID = /^[0-9a-f-]{36}$/i;
const KEY = /^[a-z0-9][a-z0-9-]*$/;
const MAX_ORGS = 200;
const DAILY_CAP = 750;      // same as the script's DAILY_CAP: real emails drafted or sent per day
const REDRAFT_DAYS = 7;
const REPLIED_DAYS = 30;

export type QueueBatchResult =
  | { ok: false; error: string }
  | {
      ok: true;
      batchId: string;
      counts: { queued: number; skipped: number; blocked: number };
      held: Array<{ org: string; status: "skipped" | "blocked"; reason: string }>;
    };

export type QueueBatchInput = {
  templateKey: string;
  orgIds: string[];
  includeUnverified?: boolean;
  /** Where Jay clicked Email: 'partners', 'org', 'schedule'. Mail merge links back from this. */
  origin?: string;
  originOrgId?: string;
  /** Visit windows to offer, per org id, when the template uses {{Windows}}. Until the slots table exists the caller supplies them. */
  windows?: Record<string, string[]>;
};

const ORIGINS = ["partners", "org", "schedule"];

export async function queueBatch(input: QueueBatchInput): Promise<QueueBatchResult> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, error: DENIED };
  if (!KEY.test(input.templateKey)) return { ok: false, error: "Pick a template." };
  const orgIds = [...new Set(input.orgIds ?? [])];
  if (!orgIds.length) return { ok: false, error: "Pick at least one organization." };
  if (orgIds.length > MAX_ORGS) return { ok: false, error: `Pick ${MAX_ORGS} organizations or fewer at a time.` };
  if (!orgIds.every((id) => UUID.test(id))) return { ok: false, error: "One of those organizations wasn't found." };
  const origin = input.origin && ORIGINS.includes(input.origin) ? input.origin : null;
  const originOrgId = input.originOrgId && UUID.test(input.originOrgId) ? input.originOrgId : null;

  const supabase = createClient(await cookies());
  const now = new Date();

  const { data: tpl } = await supabase
    .from("liftoff_email_templates")
    .select("key, name, audience, subject, body, attachments, flags, notes, archived_at")
    .eq("key", input.templateKey)
    .maybeSingle();
  if (!tpl || tpl.archived_at) return { ok: false, error: "That template wasn't found." };
  if (tpl.audience !== "partners") return { ok: false, error: "Only partner emails can be queued here for now. Student lists need a privacy decision first." };

  const { data: sig } = await supabase.from("signature").select("text, html").eq("id", 1).maybeSingle();
  if (!sig) return { ok: false, error: "The signature isn't set up yet." };

  const { data: orgs, error: orgErr } = await supabase
    .from("orgs")
    .select("id, name, status, pipeline, legacy_next_step, legacy_verify, org_contacts(id, name, greeting, role, email, is_champion, position, is_active, do_not_contact, bounced_at)")
    .in("id", orgIds)
    .eq("is_active", true);
  if (orgErr) return { ok: false, error: dbErrorMessage(orgErr, { audience: "staff", action: "load the organizations" }) };
  const byId = new Map((orgs ?? []).map((o) => [o.id as string, o as unknown as PlanOrg]));
  const ordered = orgIds.map((id) => byId.get(id)).filter((o): o is PlanOrg => Boolean(o));
  if (!ordered.length) return { ok: false, error: "Those organizations weren't found." };

  const since = (days: number) => new Date(now.getTime() - days * 864e5).toISOString();
  const flags: string[] = tpl.flags ?? [];
  const [{ data: recent }, { data: replies }, { count: usedToday }] = await Promise.all([
    supabase.from("messages").select("org_id, template_key, created_at").in("org_id", orgIds).eq("template_key", tpl.key)
      .in("status", ["queued", "claimed", "drafted", "sent"]).gte("created_at", since(REDRAFT_DAYS)),
    flags.includes("skip-replied")
      ? supabase.from("replies").select("org_id").in("org_id", orgIds).eq("kind", "reply").gte("received_at", since(REPLIED_DAYS))
      : Promise.resolve({ data: [] as Array<{ org_id: string | null }> }),
    supabase.from("messages").select("id", { count: "exact", head: true }).in("status", ["queued", "claimed", "drafted", "sent"]).gte("created_at", since(1)),
  ]);

  const hash = templateHash(
    { subject: tpl.subject, body: tpl.body, attachments: tpl.attachments ?? [], notes: [tpl.notes ?? "", ...flags].join(" ") },
    sig.text,
  );
  const plan = applyDailyCap(
    planBatch({
      template: { key: tpl.key, name: tpl.name, subject: tpl.subject, body: tpl.body, attachments: tpl.attachments ?? [], flags },
      signature: { text: sig.text, html: sig.html },
      orgs: ordered,
      now,
      includeUnverified: Boolean(input.includeUnverified),
      recent: (recent ?? []) as Array<{ org_id: string; template_key: string; created_at: string }>,
      repliedOrgIds: new Set((replies ?? []).map((r) => r.org_id).filter((x): x is string => Boolean(x))),
      windows: input.windows,
      redraftDays: REDRAFT_DAYS,
      repliedDays: REPLIED_DAYS,
    }),
    usedToday ?? 0,
    DAILY_CAP,
  );

  const { data: batch, error: batchErr } = await supabase
    .from("message_batches")
    .insert({
      kind: "drafts", template_key: tpl.key, content_hash: hash, audience: "partners", origin, origin_org_id: originOrgId,
      include_unverified: Boolean(input.includeUnverified), created_by: admin.id,
    })
    .select("id")
    .single();
  if (batchErr || !batch) return { ok: false, error: dbErrorMessage(batchErr ?? {}, { audience: "staff", action: "start the batch" }) };

  const rows = plan.items.map((i) => ({
    batch_id: batch.id, org_id: i.org_id, contact_id: i.contact_id, template_key: tpl.key, status: i.status,
    skip_reason: i.status === "queued" ? null : i.reason,
    to_addr: i.status === "queued" ? i.to : null, cc_addrs: i.status === "queued" ? i.cc : [], bcc_addrs: i.status === "queued" ? i.bcc : [],
    subject: i.status === "queued" ? i.subject : null, body_plain: i.status === "queued" ? i.plain : null, body_html: i.status === "queued" ? i.html : null,
    attachments: i.status === "queued" ? i.attachments : [], plain_only: i.plainOnly, windows_offered: i.windows,
    content_hash: hash, created_by: admin.id,
  }));
  const { error: msgErr } = await supabase.from("messages").insert(rows);
  if (msgErr) {
    // no half batches: cancel it so the bridge never picks up part of it
    await supabase.from("message_batches").update({ status: "cancelled" }).eq("id", batch.id);
    return { ok: false, error: dbErrorMessage(msgErr, { audience: "staff", action: "queue the emails" }) };
  }

  await logAdminAction({
    actor: admin, action: "outreach.batch", entityType: "message_batch", entityId: batch.id,
    after: { template: tpl.key, orgs: ordered.length, ...plan.counts, origin },
  });
  revalidatePath("/admin/outreach");
  revalidatePath("/admin/outreach/mail-merge");
  for (const id of new Set([...(originOrgId ? [originOrgId] : []), ...ordered.map((o) => o.id)])) revalidatePath(`/admin/outreach/partners/${id}`);

  return {
    ok: true,
    batchId: batch.id,
    counts: plan.counts,
    held: plan.items.filter((i) => i.status !== "queued").map((i) => ({ org: i.org_name, status: i.status as "skipped" | "blocked", reason: i.reason })),
  };
}

/** Cancel a batch that has not been drafted yet. Messages already claimed or drafted are left alone; queued ones become cancelled. */
export async function cancelBatch(batchId: string): Promise<{ ok: boolean; error?: string; cancelled?: number }> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, error: DENIED };
  if (!UUID.test(batchId)) return { ok: false, error: "That batch wasn't found." };
  const supabase = createClient(await cookies());
  const { error: bErr } = await supabase.from("message_batches").update({ status: "cancelled" }).eq("id", batchId);
  if (bErr) return { ok: false, error: dbErrorMessage(bErr, { audience: "staff", action: "cancel the batch" }) };
  const { data, error } = await supabase.from("messages").update({ status: "cancelled" }).eq("batch_id", batchId).eq("status", "queued").select("id");
  if (error) return { ok: false, error: dbErrorMessage(error, { audience: "staff", action: "cancel the queued emails" }) };
  await logAdminAction({ actor: admin, action: "outreach.batch_cancel", entityType: "message_batch", entityId: batchId, after: { cancelled: data?.length ?? 0 } });
  revalidatePath("/admin/outreach/mail-merge");
  return { ok: true, cancelled: data?.length ?? 0 };
}
