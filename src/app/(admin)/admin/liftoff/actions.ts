"use server";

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
