// Outreach Hub: visit slot rules. Pure (no server-only, no database), so the Schedule form, the server actions and the
// tests share one definition. The database view public.visit_slot_clashes is the source of truth for clashes; slotClashes
// here mirrors it so the page can warn before a save. Run the tests with: node --test src/utils/hub/test/slot-rules.test.ts

import { parseDate, type Checked, type FieldErrors } from "./org-rules.ts";

export const SLOT_KINDS = ["info session", "tabling", "fair", "LiftOff", "event", "other"] as const;
export const SLOT_STATUSES = ["open", "offered", "hold", "booked", "blocked", "cancelled"] as const;
/** Statuses that tie a person up (same list as the visit_slot_blocks view). */
export const TAKEN: readonly string[] = ["offered", "hold", "booked"];

export type SlotKind = (typeof SLOT_KINDS)[number];
export type SlotStatus = (typeof SLOT_STATUSES)[number];

export type SlotInput = {
  kind: SlotKind; status: SlotStatus; slot_date: string; starts_at: string; ends_at: string;
  org_id: string | null; label: string | null; staff: string[];
  arrive_early_min: number | null; travel_to_min: number | null; travel_from_min: number | null; notes: string | null;
};

const clean = (v: unknown) => String(v ?? "").trim();
const isOneOf = <T extends readonly string[]>(list: T, v: string): v is T[number] => (list as readonly string[]).includes(v);
const UUID = /^[0-9a-f-]{36}$/i;

/** "HH:MM" (24 hour) or "HH:MM:SS" to minutes after midnight, or null. */
export function parseTime(v: unknown): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(clean(v));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** 13:30 -> "1:30 PM". Philly time is implied: slots are stored as local wall-clock times. */
export function formatTime(v: string): string {
  const m = parseTime(v);
  if (m === null) return v;
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function minutes(v: unknown, field: string, errors: FieldErrors): number | null {
  const s = clean(v);
  if (!s) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0 || n > 240) {
    errors[field] = "Use whole minutes from 0 to 240, or leave blank.";
    return null;
  }
  return n;
}

export function validateSlot(input: Record<string, unknown>): Checked<SlotInput> {
  const errors: FieldErrors = {};
  const kind = clean(input.kind) || "info session";
  const status = clean(input.status) || "open";
  const date = parseDate(input.slot_date);
  const start = parseTime(input.starts_at);
  const end = parseTime(input.ends_at);
  const orgId = clean(input.org_id);
  const label = clean(input.label);
  const staff = clean(input.staff).split(",").map((s) => s.trim()).filter(Boolean);
  const notes = clean(input.notes);

  if (!isOneOf(SLOT_KINDS, kind)) errors.kind = "Pick a kind from the list.";
  if (!isOneOf(SLOT_STATUSES, status)) errors.status = "Pick a status from the list.";
  if (!date) errors.slot_date = "Use a real date, YYYY-MM-DD.";
  if (start === null) errors.starts_at = "Use a start time like 13:30.";
  if (end === null) errors.ends_at = "Use an end time like 14:20.";
  if (start !== null && end !== null && end <= start) errors.ends_at = "The end has to be after the start.";
  if (orgId && !UUID.test(orgId)) errors.org_id = "That organization wasn't found.";
  if (TAKEN.includes(status) && !orgId && !label) errors.label = "Offered, hold and booked need a school or an event name.";
  if (label.length > 120) errors.label = "Keep the name under 120 characters.";
  if (staff.length > 8 || staff.some((s) => s.length > 40)) errors.staff = "Up to 8 first names, separated by commas.";
  if (notes.length > 1000) errors.notes = "Keep notes under 1,000 characters.";
  const arrive = minutes(input.arrive_early_min, "arrive_early_min", errors);
  const to = minutes(input.travel_to_min, "travel_to_min", errors);
  const from = minutes(input.travel_from_min, "travel_from_min", errors);

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      kind: kind as SlotKind, status: status as SlotStatus, slot_date: date as string,
      starts_at: hhmm(start as number), ends_at: hhmm(end as number),
      org_id: orgId || null, label: label || null, staff,
      arrive_early_min: arrive, travel_to_min: to, travel_from_min: from, notes: notes || null,
    },
  };
}

export type SlotLike = {
  id: string; slot_date: string; starts_at: string; ends_at: string; status: string; staff: string[];
  arrive_early_min: number | null; travel_to_min: number | null; travel_from_min: number | null;
};

/** Minutes after midnight that a slot ties a person up: arrive early and travel there, the visit, travel back. */
export function slotBlock(s: SlotLike): { from: number; to: number; travelUnset: boolean } {
  const start = parseTime(s.starts_at) ?? 0;
  const end = parseTime(s.ends_at) ?? 0;
  return {
    from: start - (s.arrive_early_min ?? 0) - (s.travel_to_min ?? 0),
    to: end + (s.travel_from_min ?? 0),
    travelUnset: s.travel_to_min === null,
  };
}

export type Clash = { slot_a: string; slot_b: string; person: string; slot_date: string; overlap_from: string; overlap_to: string };

/** Same rule as the visit_slot_clashes view: same person, same day, blocks overlap. Lower id first. Warns, never blocks. */
export function slotClashes(slots: SlotLike[]): Clash[] {
  const out: Clash[] = [];
  const taken = slots.filter((s) => TAKEN.includes(s.status));
  for (let i = 0; i < taken.length; i++) {
    for (let j = i + 1; j < taken.length; j++) {
      const [a, b] = taken[i].id < taken[j].id ? [taken[i], taken[j]] : [taken[j], taken[i]];
      if (a.slot_date !== b.slot_date) continue;
      const ba = slotBlock(a);
      const bb = slotBlock(b);
      if (!(ba.from < bb.to && bb.from < ba.to)) continue;
      for (const person of a.staff) {
        if (!b.staff.includes(person)) continue;
        out.push({
          slot_a: a.id, slot_b: b.id, person, slot_date: a.slot_date,
          overlap_from: hhmm(Math.max(ba.from, bb.from)), overlap_to: hhmm(Math.min(ba.to, bb.to)),
        });
      }
    }
  }
  return out;
}
