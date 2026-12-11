import type { Metadata } from "next";
import Link from "next/link";
import { getStudentSegments } from "@/utils/hub/students";
import { NUDGE_SEGMENTS, SEGMENT_LABELS, type NudgeSegment } from "@/utils/hub/segments";
import { STATUS_LABELS } from "@/utils/steps";
import { phillyDateTime } from "@/utils/hub/format";

export const metadata: Metadata = { title: "Students | Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Students: applicants in the active pipeline grouped by the short-answer nudge they need (R-A, R-B, S, N), with HOLD for
 * an unresolved college-plan flag. Names, school and step status only: no email or phone is shown or copied here.
 * Student emails cannot be queued from the hub until the privacy decision is made.
 */
export default async function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.segment) ? sp.segment[0] : sp.segment;
  const segment = (NUDGE_SEGMENTS as readonly string[]).includes(raw ?? "") ? (raw as NudgeSegment) : null;
  const { rows, tally, unverified } = await getStudentSegments();
  const shown = segment ? rows.filter((r) => r.segment === segment) : rows;
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-bold ${active ? "bg-teal-dark text-white" : "bg-white text-teal-dark border border-grey-tint1 hover:bg-grey-tint4"}`;
  const step = (s: string | undefined) => (s ? STATUS_LABELS[s as keyof typeof STATUS_LABELS] ?? s : "Not started");

  return (
    <>
      <h1 className="text-2xl font-bold">Students</h1>
      <p className="mb-4 text-xs">
        {rows.length} applicants in the active pipeline{unverified ? ` (${unverified} more have not confirmed their email and are not counted)` : ""}.
        Grouped by the short-answer nudge each one needs.
      </p>
      <div className="mb-4 rounded-md border-l-4 border-orange-dark bg-orange-tint3 px-3 py-3 text-base">
        Student emails can&apos;t be queued from the hub yet. DECISION: does an application count as consent, how does a student opt out,
        and how are 16 and 17 year olds handled? Until then, nudges go through the Communication App as before.
      </div>

      <div className="mb-6 flex flex-wrap gap-2" aria-label="Segment">
        <Link className={chip(!segment)} href="/admin/outreach/students">All ({rows.length})</Link>
        {NUDGE_SEGMENTS.map((s) => (
          <Link key={s} className={chip(segment === s)} href={`/admin/outreach/students?segment=${encodeURIComponent(s)}`} title={SEGMENT_LABELS[s]}>
            {s}: {SEGMENT_LABELS[s]} ({tally[s]})
          </Link>
        ))}
      </div>
      {segment === "HOLD" && (
        <p className="mb-4 text-base font-bold">Do not nudge these students until staff clears the college-plan flag on their application.</p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No applicants in this group.</p></div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
          <table className="w-full text-left text-base">
            <thead className="bg-grey-tint3 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2">Segment</th>
                <th className="px-3 py-2">Step 1</th>
                <th className="px-3 py-2">Parent form</th>
                <th className="px-3 py-2">Short answers</th>
                <th className="px-3 py-2">Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.applicationId} className="border-t border-grey-tint2 align-top">
                  <td className="px-3 py-2">
                    <Link className="font-bold text-teal-dark underline" href={`/admin/applicants/${r.applicationId}`}>{r.name || "No name yet"}</Link>
                    <span className="block text-xs">{r.schoolName}{r.graduationYear ? `, class of ${r.graduationYear}` : ""}</span>
                  </td>
                  <td className="px-3 py-2"><span className="rounded-full bg-grey-tint3 px-2 py-0.5 text-xs font-bold" title={SEGMENT_LABELS[r.segment]}>{r.segment}</span></td>
                  <td className="px-3 py-2">{step(r.statuses[1])}</td>
                  <td className="px-3 py-2">{step(r.statuses[2])}</td>
                  <td className="px-3 py-2">{step(r.statuses[3])}</td>
                  <td className="px-3 py-2">{r.lastSignIn ? phillyDateTime(r.lastSignIn) : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
