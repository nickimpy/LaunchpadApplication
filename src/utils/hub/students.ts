import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getApplicants, parseFilters } from "@/utils/applicants";
import { nudgeSegment, segmentTally, type NudgeSegment } from "@/utils/hub/segments";
import type { StepStatus } from "@/utils/steps";

// Outreach Hub: applicants by short-answer nudge segment. Reuses the Applicants list read (active pipeline: verified and
// not archived, active cycle), so the counts here match /admin/applicants. RLS (is_admin) is the access control.
// No email address or phone number leaves this module: the page shows names, school or org, and partner status only.
// Partner status is the school's own flag (schools.is_partner, kept in step with the org's status by the partners migration).
// The linked org (orgs.school_id) adds the org page link and its status word, when staff have set one up.

export type StudentRow = {
  applicationId: string;
  name: string;
  firstName: string;
  lastName: string;
  schoolName: string;
  isPartner: boolean;
  orgId: string | null;
  orgStatus: string | null;
  graduationYear: string | null;
  statuses: Record<number, StepStatus>;
  segment: NudgeSegment;
  lastSignIn: string | null;
};

export async function getStudentSegments(): Promise<{ rows: StudentRow[]; tally: Record<NudgeSegment, number>; unverified: number }> {
  const { rows, counts } = await getApplicants(parseFilters({}));

  // school -> its org, if any. A missing table (migration not applied) just means no org links.
  const schoolIds = [...new Set(rows.map((r) => r.schoolId).filter((x): x is string => Boolean(x)))];
  const orgBySchool = new Map<string, { id: string; status: string }>();
  if (schoolIds.length) {
    const supabase = createClient(await cookies());
    const { data } = await supabase.from("orgs").select("id, status, school_id").in("school_id", schoolIds).eq("is_active", true);
    for (const o of (data ?? []) as { id: string; status: string; school_id: string }[]) orgBySchool.set(o.school_id, { id: o.id, status: o.status });
  }

  const out: StudentRow[] = rows.map((r) => {
    const org = r.schoolId ? orgBySchool.get(r.schoolId) : undefined;
    return {
      applicationId: r.applicationId,
      name: `${r.preferredName || r.firstName} ${r.lastName}`.trim(),
      firstName: r.preferredName || r.firstName,
      lastName: r.lastName,
      schoolName: r.schoolName,
      isPartner: r.isPartnerSchool,
      orgId: org?.id ?? null,
      orgStatus: org?.status ?? null,
      graduationYear: r.graduationYear,
      statuses: r.statuses,
      segment: nudgeSegment({ statuses: r.statuses, collegeWarning: r.collegeWarning, collegeWarningResolved: r.collegeWarningResolved }),
      lastSignIn: r.lastSignIn,
    };
  });
  return { rows: out, tally: segmentTally(rows.map((r) => ({ statuses: r.statuses, collegeWarning: r.collegeWarning, collegeWarningResolved: r.collegeWarningResolved }))), unverified: counts.unverified };
}
