// Outreach Hub: which short-answer nudge an applicant gets. Pure (no server-only, no database), so the Students page and
// the tests use the same rules. Run the tests with: node --test src/utils/hub/test/segments.test.ts
//
// Segments match launchpad/drafts/2026-12-10-short-answer-nudges.md (Jay's 12/10 export):
//   HOLD  college plan flagged and not resolved: do not nudge until staff clears the flag
//   R-A   Step 1 and the parent form (Step 2) done
//   R-B   Step 1 done, parent form not done yet
//   S     Step 1 started but not done
//   N     Step 1 not started (account only)
//   DONE  short answers (Step 3) already submitted or complete: no nudge needed
// Step 3 stays locked until Step 1 is complete (src/utils/steps.ts), so the message depends on where the student is.

import type { StepStatus } from "../steps.ts";

export const NUDGE_SEGMENTS = ["R-A", "R-B", "S", "N", "HOLD", "DONE"] as const;
export type NudgeSegment = (typeof NUDGE_SEGMENTS)[number];

export const SEGMENT_LABELS: Record<NudgeSegment, string> = {
  "R-A": "Step 1 and parent form done",
  "R-B": "Step 1 done, parent form not done",
  S: "Step 1 in progress",
  N: "Step 1 not started",
  HOLD: "College plan flagged, not resolved",
  DONE: "Short answers already in",
};

export type SegmentInput = {
  statuses: Partial<Record<number, StepStatus>>;
  collegeWarning: boolean;
  collegeWarningResolved: boolean;
};

const finished = (s: StepStatus | undefined) => s === "complete";
const shortAnswersIn = (s: StepStatus | undefined) => s === "submitted" || s === "pending_verification" || s === "complete";

export function nudgeSegment(a: SegmentInput): NudgeSegment {
  if (a.collegeWarning && !a.collegeWarningResolved) return "HOLD";
  if (shortAnswersIn(a.statuses[3])) return "DONE";
  const step1 = a.statuses[1] ?? "not_started";
  if (finished(step1)) return finished(a.statuses[2]) ? "R-A" : "R-B";
  if (step1 === "not_started") return "N";
  return "S";
}

/** Count per segment, every segment present (zero when empty), in display order. */
export function segmentTally(rows: SegmentInput[]): Record<NudgeSegment, number> {
  const out = Object.fromEntries(NUDGE_SEGMENTS.map((s) => [s, 0])) as Record<NudgeSegment, number>;
  for (const r of rows) out[nudgeSegment(r)]++;
  return out;
}

/** What each segment means for a nudge, in plain words, for the key on the Students page. Matches the rules above. */
export const SEGMENT_KEY: Record<NudgeSegment, { means: string; action: string }> = {
  "R-A": { means: "Step 1 and the parent form are done.", action: "Gets the short-answer nudge." },
  "R-B": { means: "Step 1 is done, the parent form is not.", action: "Gets the short-answer nudge." },
  S: { means: "Started Step 1, not finished.", action: "Gets the short-answer nudge." },
  N: { means: "Has an account, has not started Step 1.", action: "Gets the short-answer nudge." },
  HOLD: { means: "College plan flagged and not cleared.", action: "No nudge until staff clears the flag." },
  DONE: { means: "Short answers are already in.", action: "No nudge needed." },
};

/** The short plain name shown on screen for each segment. The codes (R-A, S, ...) are internal and stay out of the interface. */
export const SEGMENT_NAMES: Record<NudgeSegment, string> = {
  "R-A": "Forms done",
  "R-B": "Needs parent form",
  S: "Step 1 in progress",
  N: "Not started",
  HOLD: "On hold",
  DONE: "Short answers in",
};
