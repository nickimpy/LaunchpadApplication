import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

// Outreach Hub: reads for the Partners screens. RLS (is_admin) does the access control; nothing here uses the service role.

export const ORG_STATUSES = [
  "Prospect", "Outreach 1", "Outreach 2", "Outreach 3", "Meeting scheduled", "First meeting done",
  "Second meeting done", "Verbal yes", "Reviewing agreement", "Signed", "Active partner",
  "On hold", "Not responsive", "Declined", "Not a good fit",
] as const;
export const ORG_PIPELINES = ["Foundations", "LiftOff", "Both"] as const;

export type OrgFilters = { q: string; status: string; pipeline: string; review: boolean };

export function parseOrgFilters(sp: Record<string, string | string[] | undefined>): OrgFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined)) ?? "";
  const status = one("status");
  const pipeline = one("pipeline");
  return {
    q: one("q").trim().slice(0, 80),
    status: (ORG_STATUSES as readonly string[]).includes(status) ? status : "",
    pipeline: (ORG_PIPELINES as readonly string[]).includes(pipeline) ? pipeline : "",
    review: one("review") === "1",
  };
}

export type OrgListRow = {
  id: string; name: string; network: string; status: string; pipeline: string; liftoff_stage: string | null;
  needs_review: boolean; review_reason: string | null; contactCount: number; emailCount: number; lastTouchAt: string | null;
};

export async function getOrgList(f: OrgFilters): Promise<{ rows: OrgListRow[]; total: number; reviewCount: number }> {
  const supabase = createClient(await cookies());
  let q = supabase
    .from("orgs")
    .select("id, name, network, status, pipeline, liftoff_stage, needs_review, review_reason, org_contacts(email, is_active)")
    .eq("is_active", true)
    .order("name")
    .limit(1000);
  if (f.status) q = q.eq("status", f.status);
  if (f.pipeline) q = q.eq("pipeline", f.pipeline);
  if (f.review) q = q.eq("needs_review", true);
  if (f.q) q = q.ilike("name", `%${f.q.replace(/[%_]/g, " ")}%`);
  const [{ data }, touches, review] = await Promise.all([
    q,
    supabase.from("org_last_touch").select("org_id, last_touch_at"),
    supabase.from("orgs").select("id", { count: "exact", head: true }).eq("is_active", true).eq("needs_review", true),
  ]);
  const last = new Map<string, string>((touches.data ?? []).map((t: { org_id: string; last_touch_at: string }) => [t.org_id, t.last_touch_at]));
  const rows: OrgListRow[] = (data ?? []).map((o: Record<string, unknown>) => {
    const cs = ((o.org_contacts as { email: string | null; is_active: boolean }[]) ?? []).filter((c) => c.is_active);
    return {
      id: o.id as string, name: o.name as string, network: o.network as string, status: o.status as string,
      pipeline: o.pipeline as string, liftoff_stage: (o.liftoff_stage as string | null) ?? null,
      needs_review: Boolean(o.needs_review), review_reason: (o.review_reason as string | null) ?? null,
      contactCount: cs.length, emailCount: cs.filter((c) => c.email).length, lastTouchAt: last.get(o.id as string) ?? null,
    };
  });
  return { rows, total: rows.length, reviewCount: review.count ?? 0 };
}

export type OrgContact = {
  id: string; name: string | null; greeting: string | null; role: string | null; email: string | null; phone: string | null;
  is_champion: boolean; position: number; verify_flag: string | null; do_not_contact: boolean; bounced_at: string | null; is_active: boolean;
};
export type OrgLogEntry = { id: string; occurred_at: string; channel: string; direction: string; summary: string | null; next_step_text: string | null; next_step_due: string | null; imported: boolean };
export type OrgDetail = {
  org: Record<string, unknown> & { id: string; name: string; status: string; pipeline: string; network: string };
  contacts: OrgContact[];
  log: OrgLogEntry[];
};

export async function getOrgDetail(id: string): Promise<OrgDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createClient(await cookies());
  const { data: org } = await supabase.from("orgs").select("*").eq("id", id).maybeSingle();
  if (!org) return null;
  const [contacts, log] = await Promise.all([
    supabase.from("org_contacts").select("*").eq("org_id", id).order("position"),
    supabase.from("contact_log").select("id, occurred_at, channel, direction, summary, next_step_text, next_step_due, imported").eq("org_id", id).order("occurred_at", { ascending: false }).limit(100),
  ]);
  return { org, contacts: (contacts.data ?? []) as OrgContact[], log: (log.data ?? []) as OrgLogEntry[] };
}

/** Everything the mail merge preview needs, in one read. */
export async function getMergeOrgs() {
  const supabase = createClient(await cookies());
  const { data } = await supabase
    .from("orgs")
    .select("id, name, status, pipeline, legacy_next_step, legacy_verify, org_contacts(name, greeting, role, email, is_champion, position, is_active, do_not_contact, bounced_at)")
    .eq("is_active", true)
    .order("name")
    .limit(1000);
  return (data ?? []) as unknown as Array<{
    id: string; name: string; status: string; pipeline: string; legacy_next_step: string | null; legacy_verify: string | null;
    org_contacts: Array<{ name: string | null; greeting: string | null; role: string | null; email: string | null; is_champion: boolean; position: number; is_active: boolean; do_not_contact: boolean; bounced_at: string | null }>;
  }>;
}
