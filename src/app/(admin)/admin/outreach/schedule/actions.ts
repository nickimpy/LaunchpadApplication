"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, logAdminAction } from "@/utils/admin";
import { dbErrorMessage } from "@/utils/db-errors";
import type { HubFormState } from "@/utils/hub/form-state";
import { validateSlot } from "@/utils/hub/slot-rules";

// Schedule (visit_slots, migration 529003). RLS: any active admin reads and writes; deleting needs a super admin, so the app
// cancels instead. Every change is audit-logged. Nothing here touches Google Calendar: the Outreach calendar is still
// where people see events, and gcal_event_id is filled by the importer or by hand.

const DENIED = "Your staff access couldn't be confirmed. Log in again.";
const UUID = /^[0-9a-f-]{36}$/i;
const FIELDS = ["kind", "status", "slot_date", "starts_at", "ends_at", "org_id", "label", "staff", "arrive_early_min", "travel_to_min", "travel_from_min", "notes"];

export async function saveSlot(slotId: string | null, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  if (slotId && !UUID.test(slotId)) return { error: "That slot wasn't found." };
  const raw = Object.fromEntries(FIELDS.map((k) => [k, formData.get(k)]));
  const checked = validateSlot(raw);
  if (!checked.ok) return { fieldErrors: checked.errors };

  const supabase = createClient(await cookies());
  if (slotId) {
    const { data: before } = await supabase.from("visit_slots").select("*").eq("id", slotId).maybeSingle();
    if (!before) return { error: "That slot wasn't found." };
    const { error } = await supabase.from("visit_slots").update({ ...checked.value, needs_review: false, review_reason: null }).eq("id", slotId);
    if (error) return { error: dbErrorMessage(error, { audience: "staff", action: "save the slot" }) };
    await logAdminAction({ actor: admin, action: "outreach.slot_update", entityType: "visit_slot", entityId: slotId, before, after: checked.value });
  } else {
    const { data, error } = await supabase.from("visit_slots").insert({ ...checked.value, created_by: admin.id }).select("id").single();
    if (error || !data) return { error: dbErrorMessage(error ?? {}, { audience: "staff", action: "add the slot" }) };
    await logAdminAction({ actor: admin, action: "outreach.slot_add", entityType: "visit_slot", entityId: data.id, after: checked.value });
  }
  revalidatePath("/admin/outreach/schedule");
  return { success: slotId ? "Slot saved." : "Slot added." };
}

/** Cancel, never delete. A slot held by a queued offer is released by the messages trigger when that message is cancelled. */
export async function cancelSlot(slotId: string): Promise<{ ok: boolean; error?: string }> {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, error: DENIED };
  if (!UUID.test(slotId)) return { ok: false, error: "That slot wasn't found." };
  const supabase = createClient(await cookies());
  const { data: before } = await supabase.from("visit_slots").select("status, label, slot_date, starts_at").eq("id", slotId).maybeSingle();
  if (!before) return { ok: false, error: "That slot wasn't found." };
  const { error } = await supabase.from("visit_slots").update({ status: "cancelled" }).eq("id", slotId);
  if (error) return { ok: false, error: dbErrorMessage(error, { audience: "staff", action: "cancel the slot" }) };
  await logAdminAction({ actor: admin, action: "outreach.slot_cancel", entityType: "visit_slot", entityId: slotId, before, after: { status: "cancelled" } });
  revalidatePath("/admin/outreach/schedule");
  return { ok: true };
}
