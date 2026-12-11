import "server-only";
import { getApplicants, parseFilters } from "@/utils/applicants";
import { nudgeSegment, segmentTally, type NudgeSegment } from "@/utils/hub/segments";
import type { StepStatus } from "@/utils/steps";

// Outreach Hub: applicants by short-answer nudge segment. Reuses the Applicants list read (active pipeline: verified and
// not archived, active cycle), so the counts here match /admin/applicants. RLS (is_admin) is the access control.
// No email address or phone number leaves this module: the page shows names, school and step status only.

export type StudentRow = {
  applicationId: string;
  name: string;
  schoolName: string;
  graduationYear: string | null;
  statuses: Record<number, StepStatus>;
  segment: NudgeSegment;
  lastSignIn: string | null;
};

export async function getStudentSegments(): Promise<{ rows: StudentRow[]; tally: Record<NudgeSegment, number>; unverified: number }> {
  const { rows, counts } = await getApplicants(parseFilters({}));
  const out: StudentRow[] = rows.map((r) => ({
    applicationId: r.applicationId,
    name: `${r.preferredName || r.firstName} ${r.lastName}`.trim(),
    schoolName: r.schoolName,
    graduationYear: r.graduationYear,
    statuses: r.statuses,
    segment: nudgeSegment({ statuses: r.statuses, collegeWarning: r.collegeWarning, collegeWarningResolved: r.collegeWarningResolved }),
    lastSignIn: r.lastSignIn,
  }));
  return { rows: out, tally: segmentTally(rows.map((r) => ({ statuses: r.statuses, collegeWarning: r.collegeWarning, collegeWarningResolved: r.collegeWarningResolved }))), unverified: counts.unverified };
}
