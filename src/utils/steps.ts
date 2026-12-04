// Step metadata + dependency rules for the 7-step application (PRD: Student
// Portal). Decided dependency map: Step 1 unlocks Steps 2–6 (parallel);
// Step 7 is admin-only — visible to students but never student-actionable.

export type StepStatus =
  | "not_started"
  | "in_progress"
  | "submitted"
  | "pending_verification"
  // Staff looked at a C2L step and found it wrong or incomplete. Only staff can
  // set it (see step_progress RLS); students can move OUT of it by re-reporting,
  // which is the whole point.
  | "needs_attention"
  | "complete";

export type StepOwner = "student" | "parent" | "staff";

export type StepMeta = {
  number: number;
  name: string;
  /** Two-word label for the cramped mobile step strip. */
  shortName: string;
  owner: StepOwner;
  /** Steps a student may move themselves (matches step_progress RLS). */
  studentActionable: boolean;
  /** Highest status a student may set (RLS caps 5/6 below 'complete'). */
  maxStudentStatus: StepStatus | null;
  /** One-line description shown on the step page. */
  summary: string;
};

export const STEPS: StepMeta[] = [
  {
    number: 1,
    name: "Student Information",
    shortName: "Your info",
    owner: "student",
    studentActionable: true,
    maxStudentStatus: "complete",
    summary:
      "Tell us about yourself: contact details, school, program choice, and your parent or guardian's contact information.",
  },
  {
    number: 2,
    name: "Parent / Guardian Form",
    shortName: "Parent form",
    owner: "parent",
    studentActionable: false,
    maxStudentStatus: null,
    summary:
      "Your parent or guardian completes a short form — no account needed. They get the link by email or text once you finish Step 1, and you can share it with them too.",
  },
  {
    number: 3,
    name: "Short Answer Questions",
    shortName: "Short answers",
    owner: "student",
    studentActionable: true,
    maxStudentStatus: "complete",
    summary:
      "A few short written questions so we can get to know you. You can save your answers and come back anytime.",
  },
  {
    number: 4,
    name: "Interview",
    shortName: "Interview",
    owner: "staff",
    studentActionable: false,
    maxStudentStatus: null,
    summary:
      "A Launchpad staff member will call you to complete your interview over the phone! Check back here to make sure your interview is marked “complete” once done.",
  },
  {
    number: 5,
    name: "C2LPHL Application",
    shortName: "C2L app",
    owner: "student",
    studentActionable: true,
    maxStudentStatus: "pending_verification",
    summary:
      "Apply to Career Connected Learning PHL (C2LPHL) on their website and mark Launchpad as your top choice, then report it here. Launchpad staff verify it.",
  },
  {
    number: 6,
    name: "C2LPHL Required Documents",
    shortName: "C2L docs",
    owner: "student",
    studentActionable: true,
    maxStudentStatus: "pending_verification",
    summary:
      "Upload your required documents in the C2LPHL system, then report it here. Launchpad staff verify it. If you do not have access to the required documents, reach out to {contact_email} ASAP so we can support you with enrolling in the program.",
  },
  {
    number: 7,
    name: "Admissions Decision",
    shortName: "Decision",
    owner: "staff",
    studentActionable: false,
    maxStudentStatus: null,
    summary:
      "Launchpad staff review your completed application and make a decision. You'll get an email when your decision is ready to view here.",
  },
];

export const TOTAL_STEPS = STEPS.length;

/**
 * Applicants 18+ can authorize the release of their own records, in which case
 * Step 2 is theirs to complete (the same form a parent would sign, rebranded as
 * the records release form) instead of a parent's. The step number, order, and
 * the way it completes (through the form link, not the student's own status
 * writes) are unchanged — only how it is presented.
 */
export function withSelfRelease(meta: StepMeta): StepMeta {
  if (meta.number !== 2) return meta;
  return {
    ...meta,
    name: "Records Release Form",
    shortName: "Records form",
    owner: "student",
    // Presentation only: the student opens the form and signs it, which flips
    // the step server-side. setStepStatus() keeps using the static STEPS entry,
    // so this does NOT let a student set Step 2's status themselves.
    studentActionable: true,
    summary:
      "You're 18 or older, so you sign your own records release — the form that lets your high school send your records to Launchpad. It takes about five minutes.",
  };
}

/** Fills {placeholders} in step copy with cycle settings. */
export function fillCopy(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole);
}

export function getStepMeta(stepNumber: number): StepMeta | undefined {
  return STEPS.find((s) => s.number === stepNumber);
}

/**
 * Dependency map: Steps 2–6 stay locked until Step 1 is complete. Step 7 is
 * never locked (it's always visible) but is staff-only — see `studentActionable`.
 */
export function isStepLocked(
  stepNumber: number,
  step1Status: StepStatus,
): boolean {
  return stepNumber >= 2 && stepNumber <= 6 && step1Status !== "complete";
}

export const STATUS_LABELS: Record<StepStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  submitted: "Submitted",
  pending_verification: "Pending staff review",
  needs_attention: "Needs your attention",
  complete: "Complete",
};

/** Staff-facing wording for the same states, from the reviewer's side. */
export const STAFF_STATUS_LABELS: Record<StepStatus, string> = {
  ...STATUS_LABELS,
  pending_verification: "Pending staff review",
  needs_attention: "Reviewed — incomplete",
  complete: "Reviewed — verified",
};

/**
 * Step-agnostic staff wording, for places that label a status without a step
 * (dashboard column headers, the status filter). "Complete" stays "Complete":
 * the C2L "Reviewed — verified" wording only fits Steps 5–6.
 */
export const ADMIN_STATUS_LABELS: Record<StepStatus, string> = {
  ...STATUS_LABELS,
  needs_attention: "Flagged by staff",
};

/** Staff wording for one step's status: C2L review terms on Steps 5–6 only. */
export function adminStatusLabel(stepNumber: number, status: StepStatus): string {
  return stepNumber === 5 || stepNumber === 6
    ? STAFF_STATUS_LABELS[status]
    : ADMIN_STATUS_LABELS[status];
}

/** Stage number meaning "every step is complete, decision released". */
export const STAGE_DONE = TOTAL_STEPS + 1;

/**
 * Where an applicant currently sits: the EARLIEST step they haven't completed
 * (1–7), or STAGE_DONE once all seven are complete. Every applicant lands in
 * exactly one stage, so stage counts show the real bottleneck — "25 still owe
 * short answers", "70 waiting on an interview" — and drain downward as steps
 * finish. "Complete" means status `complete`; a C2L step a student reported
 * but staff haven't verified still counts as open (it's waiting on staff).
 */
export function currentStage(statuses: Record<number, StepStatus>): number {
  for (const step of STEPS) {
    if ((statuses[step.number] ?? "not_started") !== "complete") return step.number;
  }
  return STAGE_DONE;
}

/** Label for a stage, as staff read it on the dashboard and filter. */
export function stageLabel(stage: number): string {
  if (stage === STAGE_DONE) return "Decision released";
  const step = getStepMeta(stage);
  return step ? `${step.number}. ${step.name}` : `Step ${stage}`;
}

/** Statuses a student is allowed to set on a step (mirrors the RLS policy). */
export function studentAllowedStatuses(stepNumber: number): StepStatus[] {
  const meta = getStepMeta(stepNumber);
  if (!meta?.studentActionable || !meta.maxStudentStatus) return [];
  if (meta.maxStudentStatus === "complete") {
    return [
      "not_started",
      "in_progress",
      "submitted",
      "pending_verification",
      "complete",
    ];
  }
  // Deliberately excludes "needs_attention": only staff flag a step as
  // incomplete, mirroring step_progress_own_update's WITH CHECK list.
  return ["not_started", "in_progress", "submitted", "pending_verification"];
}

/** Everything a page or the sidebar needs to render one step. */
export type StepView = StepMeta & {
  status: StepStatus;
  locked: boolean;
  /**
   * Steps 5–6 only: the date C2LPHL opens (YYYY-MM-DD), while it's still in
   * the future. The step is also `locked` until then.
   */
  opensOn: string | null;
  /** ISO date (YYYY-MM-DD) from cycle_settings.step_deadlines, if set. */
  deadline: string | null;
};

/** Format a YYYY-MM-DD deadline without timezone drift. */
export function formatDeadline(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
