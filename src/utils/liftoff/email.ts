// LiftOff emails: merge fields and checks. Pure (no server-only) so the compose
// screen can show a live preview with exactly the text that will be sent.

export const LIFTOFF_MERGE_FIELDS = {
  first_name: "Preferred name if they gave one, otherwise first name",
  last_name: "Last name",
  full_name: "First and last name",
  email: "Their email address",
} as const;
export type LiftoffMergeField = keyof typeof LIFTOFF_MERGE_FIELDS;

/** Most people one group send may go to — a typo can't email the whole list twice. */
export const LIFTOFF_EMAIL_BATCH_MAX = 100;
/** Most emails (any template) to one inbox in 24 hours. */
export const LIFTOFF_EMAIL_PER_RECIPIENT_DAILY = 5;

export type LiftoffEmailStatus = "sent" | "failed" | "dry_run" | "capped";
export const LIFTOFF_EMAIL_STATUS_LABELS: Record<LiftoffEmailStatus, string> = {
  sent: "Sent",
  failed: "Failed",
  dry_run: "Not sent (email isn’t switched on here)",
  capped: "Skipped (daily limit for this inbox)",
};

export type MergePerson = {
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  email: string | null;
};

const FIELD = /\{\{\s*([a-z_]+)\s*\}\}/g;

function value(p: MergePerson, field: LiftoffMergeField): string {
  const first = (p.preferred_name || p.first_name || "").trim();
  switch (field) {
    case "first_name":
      return first || "there";
    case "last_name":
      return (p.last_name ?? "").trim();
    case "full_name":
      return [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || first || "there";
    case "email":
      return p.email ?? "";
  }
}

/** Fill {{fields}} for one person. Unknown fields are left as typed (caught by checkTemplate). */
export function fillMergeFields(text: string, p: MergePerson): string {
  return text.replace(FIELD, (whole, name: string) =>
    name in LIFTOFF_MERGE_FIELDS ? value(p, name as LiftoffMergeField) : whole,
  );
}

/**
 * Problems that must be fixed before sending, or null. Catches a mistyped
 * {{field}} and a starter template's [bracketed] placeholder left unfilled —
 * both would otherwise land in an applicant's inbox verbatim.
 */
export function checkLiftoffEmail(subject: string, body: string): string | null {
  if (!subject.trim()) return "Add a subject.";
  if (!body.trim()) return "Write the message.";
  if (subject.length > 200) return "The subject is too long (200 characters at most).";
  if (body.length > 20000) return "The message is too long.";
  const unknown = [...`${subject}\n${body}`.matchAll(FIELD)]
    .map((m) => m[1])
    .filter((n) => !(n in LIFTOFF_MERGE_FIELDS));
  if (unknown.length) return `Unknown merge field: {{${unknown[0]}}}. Use one of: ${Object.keys(LIFTOFF_MERGE_FIELDS).map((k) => `{{${k}}}`).join(", ")}.`;
  if (/\{\{|\}\}/.test(`${subject}${body}`.replace(FIELD, ""))) return "There's a stray {{ or }} — check the merge fields.";
  const placeholder = /\[[^\]\n]{2,}\]/.exec(`${subject}\n${body}`);
  if (placeholder) return `Fill in or remove the placeholder “${placeholder[0]}” first.`;
  return null;
}
