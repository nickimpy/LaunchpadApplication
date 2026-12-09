// LiftOff constants shared by pages, client forms, and the "use server" action
// file (which may only export async functions — so they live here).

export const LIFTOFF_STATUSES = [
  "applied",
  "reviewed",
  "interview_stage",
  "interview_scheduled",
  "interviewed",
  "offer",
  "waitlisted",
  "denied",
] as const;
export type LiftoffStatus = (typeof LIFTOFF_STATUSES)[number];

export const LIFTOFF_STATUS_LABELS: Record<LiftoffStatus, string> = {
  applied: "Applied",
  reviewed: "Reviewed",
  interview_stage: "Interview stage",
  interview_scheduled: "Interview scheduled",
  interviewed: "Interviewed",
  offer: "Offer",
  waitlisted: "Waitlisted",
  denied: "Denied",
};

export const isLiftoffStatus = (v: string): v is LiftoffStatus =>
  (LIFTOFF_STATUSES as readonly string[]).includes(v);

export const LIFTOFF_ARCHIVE_REASONS = ["duplicate", "withdrew", "test_spam", "other"] as const;
export type LiftoffArchiveReason = (typeof LIFTOFF_ARCHIVE_REASONS)[number];
export const LIFTOFF_ARCHIVE_LABELS: Record<LiftoffArchiveReason, string> = {
  duplicate: "Duplicate submission",
  withdrew: "Withdrew",
  test_spam: "Test or spam",
  other: "Other",
};
/** "duplicate" is set by the duplicates panel, not picked by hand. */
export const STAFF_LIFTOFF_ARCHIVE_REASONS = LIFTOFF_ARCHIVE_REASONS.filter(
  (r) => r !== "duplicate",
);

/**
 * Review rules: what raises a flag on an application. Flags only prompt a
 * closer look — they never change status or hide anyone. Staff edit these on
 * the LiftOff page; these are the defaults until they do.
 */
export type LiftoffRules = {
  minAge: number;
  maxAge: number;
  /** Age is measured on this date (YYYY-MM-DD) — the program start. Blank = today. */
  ageAsOf: string;
  /**
   * First 3 digits of zip codes that count as "the Philly area". Default:
   * Philadelphia, Bucks, Montgomery, Delaware and Chester counties, South
   * Jersey (Camden/Gloucester/Burlington) and northern Delaware.
   */
  localZipPrefixes: string[];
};

export const DEFAULT_LIFTOFF_RULES: LiftoffRules = {
  minAge: 18,
  maxAge: 24,
  ageAsOf: "",
  localZipPrefixes: ["080", "081", "189", "190", "191", "193", "194", "197", "198"],
};

/** The JotForm → Sheet the dashboard reads. Not secret; env can override. */
export const DEFAULT_LIFTOFF_SHEET_ID = "11wJ8_193coXExJerZSk34uUxcfou6seROgL77W-df-Y";
export const DEFAULT_LIFTOFF_SHEET_TAB = "Form responses";
/**
 * The Drive folder JotForm's Google Drive integration uploads into: one
 * subfolder per submission, titled "First Last MM-DD-YYYY". Env can override.
 */
export const DEFAULT_LIFTOFF_DRIVE_FOLDER_ID = "1Iu0fmjb332_oDH42oCSE-NEgkU0PDmX0";

/** Re-read the Sheet when the list is opened if the last sync is older than this. */
export const LIFTOFF_SYNC_STALE_MS = 5 * 60 * 1000;
