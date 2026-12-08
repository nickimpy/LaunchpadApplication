// Outreach Hub: validation rules for the org edit forms. Pure (no server-only, no database), so the server actions, the
// client forms, and the tests all use the same definitions. Run the tests with: node --test src/utils/hub/test/org-rules.test.ts

export const ORG_STATUSES = [
  "Prospect", "Outreach 1", "Outreach 2", "Outreach 3", "Meeting scheduled", "First meeting done",
  "Second meeting done", "Verbal yes", "Reviewing agreement", "Signed", "Active partner",
  "On hold", "Not responsive", "Declined", "Not a good fit",
] as const;
export const ORG_PIPELINES = ["Foundations", "LiftOff", "Both"] as const;
export const LIFTOFF_STAGES = ["Not started", "Contacted", "Meeting set", "Referring", "Hosting"] as const;
export const LOG_CHANNELS = ["email", "call", "text", "in person", "linkedin", "form", "other"] as const;
export const LOG_DIRECTIONS = ["out", "in", "internal"] as const;
export const LOG_DIRECTION_LABELS: Record<(typeof LOG_DIRECTIONS)[number], string> = {
  out: "From us",
  in: "From them",
  internal: "Internal note",
};
/** These statuses end or pause the relationship, so the reason is required and is shown on the org page. */
export const STATUS_NEEDS_REASON: readonly string[] = ["On hold", "Declined", "Not a good fit"];
export const CONTACT_ACTIONS = ["do_not_contact", "allow_contact", "deactivate", "reactivate"] as const;

export type FieldErrors = Record<string, string>;
export type Checked<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

const isOneOf = <T extends readonly string[]>(list: T, v: string): v is T[number] => (list as readonly string[]).includes(v);
const clean = (v: unknown) => String(v ?? "").trim();

/** Strict YYYY-MM-DD that is a real calendar date. Returns the same string, or null. */
export function parseDate(v: unknown): string | null {
  const s = clean(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? s : null;
}

export function validateStatusChange(input: { status: unknown; reason: unknown }): Checked<{ status: (typeof ORG_STATUSES)[number]; reason: string | null }> {
  const status = clean(input.status);
  const reason = clean(input.reason);
  const errors: FieldErrors = {};
  if (!isOneOf(ORG_STATUSES, status)) errors.status = "Pick a status from the list.";
  else if (STATUS_NEEDS_REASON.includes(status) && !reason) errors.reason = `Say why this is ${status.toLowerCase()}.`;
  if (reason.length > 500) errors.reason = "Keep the reason under 500 characters.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { status: status as (typeof ORG_STATUSES)[number], reason: reason || null } };
}

/** Program and LiftOff stage. Foundations-only orgs have no LiftOff stage. */
export function validateProgram(input: { pipeline: unknown; stage: unknown }): Checked<{ pipeline: (typeof ORG_PIPELINES)[number]; stage: (typeof LIFTOFF_STAGES)[number] | null }> {
  const pipeline = clean(input.pipeline);
  const stage = clean(input.stage);
  const errors: FieldErrors = {};
  if (!isOneOf(ORG_PIPELINES, pipeline)) errors.pipeline = "Pick Foundations, LiftOff, or Both.";
  if (stage && !isOneOf(LIFTOFF_STAGES, stage)) errors.stage = "Pick a stage from the list.";
  if (pipeline === "Foundations" && stage) errors.stage = "A Foundations-only organization has no LiftOff stage. Clear it, or change the program.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { pipeline: pipeline as (typeof ORG_PIPELINES)[number], stage: (stage || null) as (typeof LIFTOFF_STAGES)[number] | null } };
}

export type LogEntryInput = { channel: unknown; direction: unknown; summary: unknown; nextStepText: unknown; nextStepDue: unknown; occurredOn: unknown };
export type LogEntry = {
  channel: (typeof LOG_CHANNELS)[number]; direction: (typeof LOG_DIRECTIONS)[number]; summary: string;
  nextStepText: string | null; nextStepDue: string | null; occurredAt: string;
};

/**
 * One contact_log row. `today` is passed in (YYYY-MM-DD, Philly date) so this stays pure.
 * A log date may be today or earlier, never more than a day ahead. No date means now.
 */
export function validateLogEntry(input: LogEntryInput, today: string, now: Date = new Date()): Checked<LogEntry> {
  const channel = clean(input.channel);
  const direction = clean(input.direction);
  const summary = clean(input.summary);
  const nextStepText = clean(input.nextStepText);
  const dueRaw = clean(input.nextStepDue);
  const onRaw = clean(input.occurredOn);
  const errors: FieldErrors = {};
  if (!isOneOf(LOG_CHANNELS, channel)) errors.channel = "Pick how you were in touch.";
  if (!isOneOf(LOG_DIRECTIONS, direction)) errors.direction = "Say who it came from.";
  if (!summary) errors.summary = "Write a line about what happened.";
  else if (summary.length > 2000) errors.summary = "Keep it under 2,000 characters.";
  if (nextStepText.length > 500) errors.nextStepText = "Keep the next step under 500 characters.";
  let nextStepDue: string | null = null;
  if (dueRaw) {
    nextStepDue = parseDate(dueRaw);
    if (!nextStepDue) errors.nextStepDue = "Use a real date.";
    else if (!nextStepText) errors.nextStepText = "Add the next step this date is for.";
  }
  let occurredAt = now.toISOString();
  if (onRaw) {
    const on = parseDate(onRaw);
    if (!on) errors.occurredOn = "Use a real date.";
    else {
      const limit = new Date(`${today}T00:00:00Z`);
      limit.setUTCDate(limit.getUTCDate() + 1);
      if (new Date(`${on}T00:00:00Z`).getTime() > limit.getTime()) errors.occurredOn = "That date is in the future.";
      else occurredAt = `${on}T17:00:00.000Z`; // midday Philly time, either side of the clock change
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      channel: channel as LogEntry["channel"], direction: direction as LogEntry["direction"], summary,
      nextStepText: nextStepText || null, nextStepDue, occurredAt,
    },
  };
}

/** What each contact action writes. */
export function contactPatch(action: unknown): Checked<Record<string, boolean>> {
  const a = clean(action);
  if (!isOneOf(CONTACT_ACTIONS, a)) return { ok: false, errors: { action: "That action is not available." } };
  const patch: Record<(typeof CONTACT_ACTIONS)[number], Record<string, boolean>> = {
    do_not_contact: { do_not_contact: true },
    allow_contact: { do_not_contact: false },
    deactivate: { is_active: false },
    reactivate: { is_active: true },
  };
  return { ok: true, value: patch[a] };
}
