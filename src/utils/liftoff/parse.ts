// Turns the LiftOff Sheet (JotForm export) into rows for liftoff_applications.
// Pure — no network, no database — so it can be run against a saved copy of
// the Sheet in a script and checked by eye.
//
// Columns are found by HEADER TEXT, never by position: JotForm adds columns
// when the form gains a question, and staff may reorder the Sheet. Every
// column is also kept verbatim in `answers`, so a new question shows up on the
// profile with no code change.

import { PROGRAM_TIME_ZONE } from "@/utils/dates";

export type LiftoffSheetRow = {
  submission_id: string;
  submitted_at: string | null;
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  education: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  answers: Record<string, string>;
};

/** Typed column → the start of its header in the Sheet (lowercased). */
const HEADERS = {
  submission_id: "submission id",
  submitted_at: "submission date",
  first_name: "full legal name - first name",
  last_name: "full legal name - last name",
  preferred_name: "preferred name",
  email: "email",
  phone: "phone number",
  date_of_birth: "date of birth",
  education: "what’s your highest level of education",
  city: "home address - city",
  state: "home address - state",
  zip: "home address - postal",
} as const;

const clean = (h: string) => h.trim().toLowerCase().replace(/'/g, "’");

/** Column index for each typed field, or -1 when the Sheet doesn't have it. */
export function mapHeaders(header: string[]): Record<keyof typeof HEADERS, number> {
  const cleaned = header.map(clean);
  const out = {} as Record<keyof typeof HEADERS, number>;
  for (const [key, start] of Object.entries(HEADERS) as [keyof typeof HEADERS, string][]) {
    out[key] = cleaned.findIndex((h) => h.startsWith(start));
  }
  return out;
}

const blankToNull = (v: string | undefined) => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

/** JotForm dates are MM-DD-YYYY (or with slashes) → YYYY-MM-DD. */
export function parseDob(v: string | null): string | null {
  if (!v) return null;
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(v.trim());
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  return iso ? v.trim() : null;
}

/**
 * Sheets drops leading zeros from zip codes it reads as numbers ("02124" →
 * "2124"), which is every New Jersey and New England zip. Pad back to 5.
 */
export function parseZip(v: string | null): string | null {
  if (!v) return null;
  const digits = v.trim().match(/^(\d{3,5})(?:-\d{4})?$/);
  return digits ? digits[1].padStart(5, "0") : v.trim();
}

/** Minutes the given zone is ahead of UTC at that instant (negative for ET). */
function zoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asZone = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return (asZone - utcMs) / 60000;
}

/** "2026-10-23 20:06:10" (Eastern, as JotForm writes it) → ISO timestamp. */
export function parseSubmittedAt(v: string | null): string | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v.trim());
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const offset = zoneOffsetMinutes(naive, PROGRAM_TIME_ZONE);
  return new Date(naive - offset * 60000).toISOString();
}

/**
 * Sheet values (first row = headers) → one row per submission. Rows without a
 * Submission ID are skipped (blank lines, notes staff typed into the Sheet).
 */
export function parseLiftoffSheet(values: string[][]): {
  rows: LiftoffSheetRow[];
  skipped: number;
  missingColumns: string[];
} {
  const [header = [], ...body] = values;
  const idx = mapHeaders(header);
  const missingColumns = (Object.keys(idx) as (keyof typeof idx)[])
    .filter((k) => idx[k] === -1)
    .map((k) => HEADERS[k]);
  if (idx.submission_id === -1) return { rows: [], skipped: body.length, missingColumns };

  const get = (row: string[], key: keyof typeof idx) =>
    idx[key] === -1 ? null : blankToNull(row[idx[key]]);

  const rows: LiftoffSheetRow[] = [];
  let skipped = 0;
  for (const row of body) {
    const submissionId = get(row, "submission_id");
    if (!submissionId) {
      skipped += 1;
      continue;
    }
    const answers: Record<string, string> = {};
    header.forEach((h, i) => {
      const v = (row[i] ?? "").trim();
      if (h.trim() && v) answers[h.trim()] = v;
    });
    rows.push({
      submission_id: submissionId,
      submitted_at: parseSubmittedAt(get(row, "submitted_at")),
      first_name: get(row, "first_name"),
      last_name: get(row, "last_name"),
      preferred_name: get(row, "preferred_name"),
      email: get(row, "email")?.toLowerCase() ?? null,
      phone: get(row, "phone"),
      date_of_birth: parseDob(get(row, "date_of_birth")),
      education: get(row, "education"),
      city: get(row, "city"),
      state: get(row, "state"),
      zip: parseZip(get(row, "zip")),
      answers,
    });
  }
  return { rows, skipped, missingColumns };
}

/**
 * JotForm's Drive integration names each submission folder "First Last
 * MM-DD-YYYY" (name + date of birth). → { name, dob: YYYY-MM-DD }, or null.
 */
export function parseDriveFolderTitle(title: string): { name: string; dob: string } | null {
  const m = /^(.*?)\s+(\d{1,2})-(\d{1,2})-(\d{4})(?:\s*\(\d+\))?\s*$/.exec(title.trim());
  if (!m) return null;
  return { name: m[1].trim(), dob: `${m[4]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` };
}
