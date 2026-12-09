"use server";

import { editNote, removeNote } from "@/utils/notes";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, logAdminAction } from "@/utils/admin";
import { dbErrorMessage, type DbError } from "@/utils/db-errors";
import { syncLiftoff } from "@/utils/liftoff/sync";
import { pairKey } from "@/utils/duplicates";
import {
  DEFAULT_LIFTOFF_RULES,
  LIFTOFF_STATUS_LABELS,
  STAFF_LIFTOFF_ARCHIVE_REASONS,
  isLiftoffStatus,
  type LiftoffRules,
} from "@/utils/liftoff/options";
import type { LiftoffFormState } from "@/utils/liftoff/form-state";
import { LIFTOFF_EMAIL_BATCH_MAX, LIFTOFF_EMAIL_PER_RECIPIENT_DAILY, checkLiftoffEmail } from "@/utils/liftoff/email";
import { sendLiftoffEmails } from "@/utils/liftoff/send";

// Staff actions for LiftOff. "use server" files may only export async
// functions — constants and types live in utils/liftoff/*. Every change to an
// application is audit-logged (entity_type 'liftoff_application').

const DENIED = "Your staff access couldn't be confirmed. Log in again.";
const ENTITY = "liftoff_application";
const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const failed = (error: DbError, action: string) =>
  dbErrorMessage(error, { audience: "staff", action });

function refresh(id?: string) {
  revalidatePath("/admin/liftoff");
  if (id) revalidatePath(`/admin/liftoff/${id}`);
}

export async function syncNow(): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const r = await syncLiftoff();
  refresh();
  if (!r.ok) return { error: r.error ?? "The sync failed." };
  const parts = [`${r.added} new`, `${r.updated} updated`];
  if (r.missing) parts.push(`${r.missing} no longer in the Sheet`);
  return { success: `Synced from the Sheet: ${parts.join(", ")}.` };
}

export async function setLiftoffStatus(
  id: string,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const status = field(formData, "status");
  if (!isLiftoffStatus(status)) return { error: "Pick a status." };

  const supabase = createClient(await cookies());
  const { data: before } = await supabase
    .from("liftoff_applications")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (!before) return { error: "That application wasn't found." };
  if (before.status === status) return { success: "No change." };

  const { error } = await supabase
    .from("liftoff_applications")
    .update({ status, status_changed_at: new Date().toISOString(), status_changed_by: admin.id })
    .eq("id", id);
  if (error) return { error: failed(error, "update the status") };

  await logAdminAction({
    actor: admin,
    action: "liftoff.status",
    entityType: ENTITY,
    entityId: id,
    before: { status: before.status },
    after: { status },
  });
  refresh(id);
  return { success: `Status set to ${LIFTOFF_STATUS_LABELS[status]}.` };
}

export async function addLiftoffNote(
  id: string,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const body = field(formData, "body");
  if (!body) return { error: "Write the note first." };

  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_notes")
    .insert({ application_id: id, author_id: admin.id, body });
  if (error) return { error: failed(error, "add the note") };
  refresh(id);
  return { success: "Note added." };
}

export async function archiveLiftoff(
  id: string,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const reason = field(formData, "reason");
  const note = field(formData, "note");
  if (!(STAFF_LIFTOFF_ARCHIVE_REASONS as string[]).includes(reason)) return { error: "Pick a reason." };
  if (reason === "other" && !note) return { error: "Add a note saying why." };

  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_applications")
    .update({
      archived_at: new Date().toISOString(),
      archived_by: admin.id,
      archive_reason: reason,
      archive_note: note || null,
    })
    .eq("id", id);
  if (error) return { error: failed(error, "archive the application") };
  await logAdminAction({ actor: admin, action: "liftoff.archive", entityType: ENTITY, entityId: id, after: { reason, note } });
  refresh(id);
  return { success: "Archived. It's hidden from the active list and can be restored." };
}

export async function restoreLiftoff(id: string): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_applications")
    .update({ archived_at: null, archived_by: null, archive_reason: null, archive_note: null, duplicate_of: null })
    .eq("id", id);
  if (error) return { error: failed(error, "restore the application") };
  await logAdminAction({ actor: admin, action: "liftoff.restore", entityType: ENTITY, entityId: id });
  refresh(id);
  return { success: "Restored to the active list." };
}

/** Keep one submission from a duplicate group; archive the others as duplicates of it. */
export async function keepLiftoffDuplicate(keepId: string, otherIds: string[]): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const others = otherIds.filter((x) => x !== keepId);
  if (others.length === 0) return { error: "Nothing to archive." };

  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_applications")
    .update({
      archived_at: new Date().toISOString(),
      archived_by: admin.id,
      archive_reason: "duplicate",
      duplicate_of: keepId,
    })
    .in("id", others);
  if (error) return { error: failed(error, "archive the duplicates") };
  for (const id of others) {
    await logAdminAction({ actor: admin, action: "liftoff.archive", entityType: ENTITY, entityId: id, after: { reason: "duplicate", duplicate_of: keepId } });
  }
  refresh();
  return { success: `Kept one, archived ${others.length} as duplicate${others.length === 1 ? "" : "s"}.` };
}

/** "These are different people" — stop suggesting every pair in the group. */
export async function dismissLiftoffDuplicates(ids: string[]): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const rows: { app_a: string; app_b: string; dismissed_by: string }[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = pairKey(ids[i], ids[j]).split("|");
      rows.push({ app_a: a, app_b: b, dismissed_by: admin.id });
    }
  }
  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_duplicate_dismissals")
    .upsert(rows, { onConflict: "app_a,app_b", ignoreDuplicates: true });
  if (error) return { error: failed(error, "dismiss the duplicate suggestion") };
  refresh();
  return { success: "Marked as different people." };
}

export async function saveLiftoffRules(
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const minAge = Number(field(formData, "minAge"));
  const maxAge = Number(field(formData, "maxAge"));
  const ageAsOf = field(formData, "ageAsOf");
  const prefixes = field(formData, "localZipPrefixes")
    .split(/[\s,]+/)
    .filter(Boolean);

  if (!Number.isInteger(minAge) || !Number.isInteger(maxAge) || minAge < 0 || maxAge < minAge) {
    return { error: "Ages must be whole numbers, with the maximum at least the minimum." };
  }
  if (ageAsOf && !/^\d{4}-\d{2}-\d{2}$/.test(ageAsOf)) return { error: "Pick a valid date, or leave it blank." };
  const bad = prefixes.find((p) => !/^\d{3}$/.test(p));
  if (bad) return { error: `“${bad}” isn't a 3-digit zip prefix.` };

  const rules: LiftoffRules = {
    minAge,
    maxAge,
    ageAsOf,
    localZipPrefixes: prefixes.length ? [...new Set(prefixes)] : DEFAULT_LIFTOFF_RULES.localZipPrefixes,
  };
  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_settings")
    .upsert({ key: "rules", value: rules, updated_at: new Date().toISOString(), updated_by: admin.id }, { onConflict: "key" });
  if (error) return { error: failed(error, "save the review rules") };
  await logAdminAction({ actor: admin, action: "liftoff.rules", entityType: "liftoff_settings", entityId: admin.id, after: rules });
  refresh();
  return { success: "Review rules saved." };
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f-]{36}$/i;

/** Send one message (merge fields filled per person) to the chosen applicants. */
export async function sendLiftoffEmail(
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const ids = [...new Set(formData.getAll("id").map(String).filter((x) => UUID.test(x)))];
  const subject = field(formData, "subject");
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  const templateId = field(formData, "template_id");
  const thenStatus = field(formData, "then_status");

  if (ids.length === 0) return { error: "No applicants selected." };
  if (ids.length > LIFTOFF_EMAIL_BATCH_MAX) {
    return { error: `That's ${ids.length} people — send to ${LIFTOFF_EMAIL_BATCH_MAX} or fewer at a time.` };
  }
  const problem = checkLiftoffEmail(subject, body);
  if (problem) return { error: problem };
  if (thenStatus && !isLiftoffStatus(thenStatus)) return { error: "Pick a valid status." };

  const supabase = createClient(await cookies());
  const { data: apps, error } = await supabase
    .from("liftoff_applications")
    .select("id, first_name, last_name, preferred_name, email, archived_at")
    .in("id", ids);
  if (error) return { error: failed(error, "load the applicants") };
  const recipients = (apps ?? []).filter((a) => a.email && !a.archived_at);
  if (recipients.length === 0) return { error: "None of the selected applicants can be emailed (archived or no email)." };

  const r = await sendLiftoffEmails({
    recipients,
    subject,
    body,
    templateId: UUID.test(templateId) ? templateId : null,
    sentBy: admin.id,
  });

  // Optional pipeline move, only for people whose email actually went.
  let moved = 0;
  if (thenStatus && isLiftoffStatus(thenStatus) && r.sent.length && !r.dryRun) {
    const { data: before } = await supabase
      .from("liftoff_applications")
      .select("id, status")
      .in("id", r.sent)
      .neq("status", thenStatus);
    for (const b of before ?? []) {
      const { error: upErr } = await supabase
        .from("liftoff_applications")
        .update({ status: thenStatus, status_changed_at: new Date().toISOString(), status_changed_by: admin.id })
        .eq("id", b.id);
      if (upErr) continue;
      moved += 1;
      await logAdminAction({
        actor: admin,
        action: "liftoff.status",
        entityType: ENTITY,
        entityId: b.id as string,
        before: { status: b.status },
        after: { status: thenStatus },
      });
    }
  }

  revalidatePath("/admin/liftoff");
  for (const id of ids) revalidatePath(`/admin/liftoff/${id}`);

  const skipped = ids.length - recipients.length;
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  const parts = [
    r.dryRun
      ? `${n(r.sent.length, "email")} recorded but NOT sent — email isn't switched on in this environment`
      : `${n(r.sent.length, "email")} sent`,
  ];
  if (r.failed) parts.push(`${r.failed} failed`);
  if (r.capped) parts.push(`${r.capped} skipped (already emailed ${LIFTOFF_EMAIL_PER_RECIPIENT_DAILY} times today)`);
  if (skipped) parts.push(`${skipped} skipped (archived or no email)`);
  if (moved) parts.push(`${n(moved, "applicant")} moved to ${LIFTOFF_STATUS_LABELS[thenStatus as keyof typeof LIFTOFF_STATUS_LABELS]}`);
  const msg = `${parts.join(", ")}.`;
  return r.sent.length === 0 ? { error: msg } : { success: msg };
}

export async function saveLiftoffTemplate(
  id: string | null,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const name = field(formData, "name");
  const subject = field(formData, "subject");
  const body = String(formData.get("body") ?? "").replace(/\r\n/g, "\n").trim();
  if (!name) return { error: "Give the template a name." };
  if (!subject || !body) return { error: "A template needs a subject and a message." };

  const supabase = createClient(await cookies());
  const row = { name, subject, body, updated_at: new Date().toISOString(), updated_by: admin.id };
  const { error } = id
    ? await supabase.from("liftoff_email_templates").update(row).eq("id", id)
    : await supabase.from("liftoff_email_templates").insert(row);
  if (error) return { error: failed(error, "save the template") };
  revalidatePath("/admin/liftoff/templates");
  revalidatePath("/admin/liftoff/email");
  return { success: id ? "Template saved." : "Template added." };
}

/** Archive (hide) or restore a template. Templates are never deleted. */
export async function setLiftoffTemplateArchived(id: string, archived: boolean): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_email_templates")
    .update({ archived_at: archived ? new Date().toISOString() : null, updated_by: admin.id })
    .eq("id", id);
  if (error) return { error: failed(error, archived ? "archive the template" : "restore the template") };
  revalidatePath("/admin/liftoff/templates");
  revalidatePath("/admin/liftoff/email");
  return { success: archived ? "Template archived." : "Template restored." };
}

// ---------------------------------------------------------------------------
// Review flags
// ---------------------------------------------------------------------------

const FLAG_KINDS = ["age", "advanced_degree", "location"];

/** Mark one review flag resolved (staff talked to them and have a plan). */
export async function resolveLiftoffFlag(
  id: string,
  kind: string,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (!FLAG_KINDS.includes(kind)) return { error: "That flag wasn't recognized. Refresh the page." };
  const note = field(formData, "note");
  if (!note) return { error: "Add a short note on what you found and the plan." };

  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_flag_reviews")
    .insert({ application_id: id, kind, note, resolved_by: admin.id });
  if (error) {
    if (error.code === "23505") return { success: "Already resolved." };
    return { error: failed(error, "resolve the flag") };
  }
  await logAdminAction({ actor: admin, action: "liftoff.flag_resolve", entityType: ENTITY, entityId: id, after: { kind, note } });
  refresh(id);
  return { success: "Flag resolved." };
}

/** Put a resolved flag back (kept in history, never deleted). */
export async function reopenLiftoffFlag(id: string, kind: string): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const supabase = createClient(await cookies());
  const { error } = await supabase
    .from("liftoff_flag_reviews")
    .update({ reopened_at: new Date().toISOString(), reopened_by: admin.id })
    .eq("application_id", id)
    .eq("kind", kind)
    .is("reopened_at", null);
  if (error) return { error: failed(error, "reopen the flag") };
  await logAdminAction({ actor: admin, action: "liftoff.flag_reopen", entityType: ENTITY, entityId: id, after: { kind } });
  refresh(id);
  return { success: "Flag reopened." };
}

/** Set the same status on every applicant ticked on the list. */
export async function setLiftoffStatusBulk(
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const ids = [...new Set(formData.getAll("id").map(String).filter((x) => UUID.test(x)))];
  const status = field(formData, "bulk_status");
  if (ids.length === 0) return { error: "Tick at least one applicant first." };
  if (!isLiftoffStatus(status)) return { error: "Pick a status to set." };

  const supabase = createClient(await cookies());
  const { data: before, error: readErr } = await supabase
    .from("liftoff_applications")
    .select("id, status")
    .in("id", ids);
  if (readErr) return { error: failed(readErr, "load the applicants") };
  const changing = (before ?? []).filter((b) => b.status !== status);
  if (changing.length === 0) return { success: `Everyone ticked is already ${LIFTOFF_STATUS_LABELS[status]}.` };

  const { error } = await supabase
    .from("liftoff_applications")
    .update({ status, status_changed_at: new Date().toISOString(), status_changed_by: admin.id })
    .in("id", changing.map((b) => b.id as string));
  if (error) return { error: failed(error, "update the statuses") };
  for (const b of changing) {
    await logAdminAction({
      actor: admin,
      action: "liftoff.status",
      entityType: ENTITY,
      entityId: b.id as string,
      before: { status: b.status },
      after: { status },
    });
  }
  revalidatePath("/admin/liftoff");
  for (const b of changing) revalidatePath(`/admin/liftoff/${b.id}`);
  const n = changing.length;
  return { success: `${n} applicant${n === 1 ? "" : "s"} moved to ${LIFTOFF_STATUS_LABELS[status]}.` };
}

// ---------------------------------------------------------------------------
// Notes: edit / remove (author or super admin; removal is soft)
// ---------------------------------------------------------------------------

export async function updateLiftoffNote(
  noteId: string,
  _prev: LiftoffFormState,
  formData: FormData,
): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const r = await editNote("liftoff_notes", admin, noteId, String(formData.get("body") ?? ""));
  if (r.error) return { error: r.error };
  refresh(r.applicationId);
  return { success: "Note saved." };
}

export async function removeLiftoffNote(noteId: string): Promise<LiftoffFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const r = await removeNote("liftoff_notes", admin, noteId);
  if (r.error) return { error: r.error };
  refresh(r.applicationId);
  return { success: "Note removed." };
}
