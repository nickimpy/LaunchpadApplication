"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, logAdminAction } from "@/utils/admin";
import { dbErrorMessage, type DbError } from "@/utils/db-errors";
import type { HubFormState } from "@/utils/hub/form-state";
import { contactPatch, validateLogEntry, validateProgram, validateStatusChange } from "@/utils/hub/org-rules";

// Staff actions for the Outreach Hub org page. "use server" files may only export async functions, so the rules live
// in utils/hub/org-rules.ts and the result type in utils/hub/form-state.ts. RLS (is_admin) is the access control; every
// change is audit-logged. Nothing here deletes: archiving and deactivating are flags.

const DENIED = "Your staff access couldn't be confirmed. Log in again.";
const field = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const failed = (error: DbError, action: string) => dbErrorMessage(error, { audience: "staff", action });
const UUID = /^[0-9a-f-]{36}$/i;
/** Today's date in Philadelphia, as YYYY-MM-DD. */
const phillyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

function refresh(orgId: string) {
  revalidatePath("/admin/outreach");
  revalidatePath(`/admin/outreach/partners/${orgId}`);
  revalidatePath("/admin/outreach/mail-merge");
}

export async function setOrgStatus(orgId: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (!UUID.test(orgId)) return { error: "That organization wasn't found." };
  const checked = validateStatusChange({ status: field(formData, "status"), reason: field(formData, "reason") });
  if (!checked.ok) return { fieldErrors: checked.errors };

  const supabase = createClient(await cookies());
  const { data: before } = await supabase.from("orgs").select("status, status_reason").eq("id", orgId).maybeSingle();
  if (!before) return { error: "That organization wasn't found." };
  if (before.status === checked.value.status && (before.status_reason ?? null) === checked.value.reason) return { success: "No change." };

  const { error } = await supabase.from("orgs").update({ status: checked.value.status, status_reason: checked.value.reason }).eq("id", orgId);
  if (error) return { error: failed(error, "update the status") };

  await logAdminAction({
    actor: admin, action: "outreach.status", entityType: "org", entityId: orgId,
    before: { status: before.status, reason: before.status_reason ?? null },
    after: { status: checked.value.status, reason: checked.value.reason },
  });
  refresh(orgId);
  return { success: `Status is now ${checked.value.status}.` };
}

export async function setOrgProgram(orgId: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (!UUID.test(orgId)) return { error: "That organization wasn't found." };
  const checked = validateProgram({ pipeline: field(formData, "pipeline"), stage: field(formData, "stage") });
  if (!checked.ok) return { fieldErrors: checked.errors };

  const supabase = createClient(await cookies());
  const { data: before } = await supabase.from("orgs").select("pipeline, liftoff_stage").eq("id", orgId).maybeSingle();
  if (!before) return { error: "That organization wasn't found." };
  if (before.pipeline === checked.value.pipeline && (before.liftoff_stage ?? null) === checked.value.stage) return { success: "No change." };

  const { error } = await supabase.from("orgs").update({ pipeline: checked.value.pipeline, liftoff_stage: checked.value.stage }).eq("id", orgId);
  if (error) return { error: failed(error, "update the program") };

  await logAdminAction({
    actor: admin, action: "outreach.program", entityType: "org", entityId: orgId,
    before: { pipeline: before.pipeline, stage: before.liftoff_stage ?? null },
    after: { pipeline: checked.value.pipeline, stage: checked.value.stage },
  });
  refresh(orgId);
  return { success: "Program saved." };
}

export async function addLogEntry(orgId: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (!UUID.test(orgId)) return { error: "That organization wasn't found." };
  const checked = validateLogEntry(
    {
      channel: field(formData, "channel"), direction: field(formData, "direction"), summary: field(formData, "summary"),
      nextStepText: field(formData, "nextStepText"), nextStepDue: field(formData, "nextStepDue"), occurredOn: field(formData, "occurredOn"),
    },
    phillyToday(),
  );
  if (!checked.ok) return { fieldErrors: checked.errors };
  const v = checked.value;

  const supabase = createClient(await cookies());
  const { data: org } = await supabase.from("orgs").select("id").eq("id", orgId).eq("is_active", true).maybeSingle();
  if (!org) return { error: "That organization wasn't found." };

  const { data: row, error } = await supabase
    .from("contact_log")
    .insert({
      org_id: orgId, occurred_at: v.occurredAt, channel: v.channel, direction: v.direction, summary: v.summary,
      next_step_text: v.nextStepText, next_step_due: v.nextStepDue, owner_id: admin.id, created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return { error: failed(error, "save the log entry") };

  await logAdminAction({
    actor: admin, action: "outreach.log", entityType: "org", entityId: orgId,
    after: { log_id: row?.id, channel: v.channel, direction: v.direction },
  });
  refresh(orgId);
  return { success: "Added to the timeline." };
}

export async function setContactFlag(orgId: string, contactId: string, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (!UUID.test(orgId) || !UUID.test(contactId)) return { error: "That contact wasn't found." };
  const checked = contactPatch(field(formData, "action"));
  if (!checked.ok) return { error: checked.errors.action };

  const supabase = createClient(await cookies());
  // The contact must belong to the organization on the page, so a stale or forged id cannot change another org's contact.
  const { data: before } = await supabase.from("org_contacts").select("org_id, is_active, do_not_contact").eq("id", contactId).maybeSingle();
  if (!before || before.org_id !== orgId) return { error: "That contact wasn't found." };

  const { error } = await supabase.from("org_contacts").update(checked.value).eq("id", contactId);
  if (error) return { error: failed(error, "update the contact") };

  await logAdminAction({
    actor: admin, action: "outreach.contact", entityType: "org_contact", entityId: contactId,
    before: { is_active: before.is_active, do_not_contact: before.do_not_contact }, after: checked.value,
  });
  refresh(orgId);
  return { success: "Saved." };
}
