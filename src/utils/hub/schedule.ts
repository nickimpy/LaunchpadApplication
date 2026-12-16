import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import type { Clash } from "@/utils/hub/slot-rules";

// Outreach Hub: reads for the Schedule page (migration 529003). Clashes come from the visit_slot_clashes view, which counts
// arrive-early and travel minutes. RLS (is_admin) is the access control; nothing here uses the service role.

export type SlotRow = {
  id: string; kind: string; status: string; slot_date: string; starts_at: string; ends_at: string;
  org_id: string | null; label: string | null; staff: string[];
  arrive_early_min: number | null; travel_to_min: number | null; travel_from_min: number | null;
  gcal_event_id: string | null; reserved_by: string | null; notes: string | null; needs_review: boolean; review_reason: string | null;
  orgs: { name: string } | null;
};

const SLOT_COLUMNS =
  "id, kind, status, slot_date, starts_at, ends_at, org_id, label, staff, arrive_early_min, travel_to_min, travel_from_min, gcal_event_id, reserved_by, notes, needs_review, review_reason, orgs(name)";

export async function getSchedule(fromDate: string, days = 42): Promise<{ slots: SlotRow[]; clashes: Clash[]; orgs: { id: string; name: string }[]; error: string | null }> {
  const supabase = createClient(await cookies());
  const to = new Date(`${fromDate}T12:00:00Z`);
  to.setUTCDate(to.getUTCDate() + days);
  const toDate = to.toISOString().slice(0, 10);
  const [slots, clashes, orgs] = await Promise.all([
    supabase.from("visit_slots").select(SLOT_COLUMNS).neq("status", "cancelled").gte("slot_date", fromDate).lte("slot_date", toDate)
      .order("slot_date").order("starts_at").limit(500),
    supabase.from("visit_slot_clashes").select("slot_a, slot_b, person, slot_date, overlap_from, overlap_to").gte("slot_date", fromDate).lte("slot_date", toDate),
    supabase.from("orgs").select("id, name").eq("is_active", true).order("name").limit(1000),
  ]);
  const toHHMM = (ts: string) => (ts.match(/T?(\d{2}:\d{2})/) ?? [])[1] ?? ts;
  return {
    slots: (slots.data ?? []) as unknown as SlotRow[],
    clashes: ((clashes.data ?? []) as Clash[]).map((c) => ({ ...c, overlap_from: toHHMM(String(c.overlap_from)), overlap_to: toHHMM(String(c.overlap_to)) })),
    orgs: (orgs.data ?? []) as { id: string; name: string }[],
    // a missing table (migration 529003 not applied) shows as a message, not a crash
    error: slots.error ? slots.error.message : null,
  };
}

export async function getSlot(id: string): Promise<SlotRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createClient(await cookies());
  const { data } = await supabase.from("visit_slots").select(SLOT_COLUMNS).eq("id", id).maybeSingle();
  return (data as unknown as SlotRow) ?? null;
}
