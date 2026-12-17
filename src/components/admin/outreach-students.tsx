import Link from "next/link";
import type { StudentRow } from "@/utils/hub/students";
import { NUDGE_SEGMENTS, SEGMENT_KEY, SEGMENT_LABELS, SEGMENT_NAMES, type NudgeSegment } from "@/utils/hub/segments";
import { DEFAULT_SORT, parseSort, sortStudents, type SortDir, type StudentSort } from "@/utils/hub/student-sort";
import { phillyDateTime } from "@/utils/hub/format";
import { SegmentKey, type KeyItem } from "@/components/admin/outreach-segment-key";

/** The Students screen: chips, the key popup, and the sortable table. Pure display; the page does the reading and sorting inputs. */
export function StudentsView({ rows, tally, unverified, segment, sort, dir }: {
  rows: StudentRow[]; tally: Record<NudgeSegment, number>; unverified: number; segment: NudgeSegment | null; sort: StudentSort; dir: SortDir;
}) {
  const shown = sortStudents(segment ? rows.filter((r) => r.segment === segment) : rows, sort, dir);
  const url = (o: { segment?: string | null; sort?: StudentSort; dir?: string }) => {
    const q = new URLSearchParams();
    const seg = o.segment === undefined ? segment : o.segment;
    if (seg) q.set("segment", seg);
    const s = o.sort ?? sort;
    const d = o.dir ?? dir;
    if (s !== DEFAULT_SORT.sort || d !== parseSort(s, undefined).dir) { q.set("sort", s); q.set("dir", d); }
    const str = q.toString();
    return `/admin/outreach/students${str ? `?${str}` : ""}`;
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-bold ${active ? "bg-teal-dark text-white" : "bg-white text-teal-dark border border-grey-tint1 hover:bg-grey-tint4"}`;
  const keyItems: KeyItem[] = NUDGE_SEGMENTS.map((s) => ({ code: s, name: SEGMENT_NAMES[s], ...SEGMENT_KEY[s], count: tally[s], href: url({ segment: s }), active: segment === s }));

  const heads: { key: StudentSort; label: string }[] = [
    { key: "name", label: "Student" }, { key: "school", label: "School / org" }, { key: "partner", label: "Partner" },
    { key: "class", label: "Class" }, { key: "segment", label: "Group" }, { key: "signin", label: "Last sign-in" },
  ];

  return (
    <>
      <h1 className="text-2xl font-bold">Students</h1>
      <p className="mb-1 text-xs">
        {rows.length} applicants in the active pipeline
        {unverified ? `; ${unverified} more haven’t confirmed their email and aren’t counted` : ""}.
      </p>
      <p className="mb-4 text-xs">Student emails can’t be queued from here yet. Nudges still go through the Communication App.</p>

      <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Group">
        <SegmentKey items={keyItems} allHref={url({ segment: null })} allCount={rows.length} allActive={!segment} />
        <Link className={chip(!segment)} href={url({ segment: null })}>All {rows.length}</Link>
        {NUDGE_SEGMENTS.map((s) => (
          <Link key={s} className={chip(segment === s)} href={url({ segment: s })} title={SEGMENT_LABELS[s]}>
            {SEGMENT_NAMES[s]} {tally[s]}
          </Link>
        ))}
      </div>
      {segment === "HOLD" && (
        <p className="mb-4 text-base font-bold">Don’t nudge these students until staff clears the college-plan flag on their application.</p>
      )}

      {shown.length === 0 ? (
        <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No applicants in this group.</p></div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
          <table className="w-full text-left text-base">
            <caption className="sr-only">Students. Column headings sort the table.</caption>
            <thead className="bg-grey-tint3 text-xs uppercase tracking-wide">
              <tr>
                {heads.map((h) => {
                  const on = sort === h.key;
                  const next = on ? (dir === "asc" ? "desc" : "asc") : parseSort(h.key, undefined).dir;
                  return (
                    <th key={h.key} scope="col" className="px-3 py-2" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                      <Link href={url({ sort: h.key, dir: next })} className="font-bold hover:underline">
                        {h.label}{on ? (dir === "asc" ? " ↑" : " ↓") : ""}
                      </Link>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.applicationId} className="border-t border-grey-tint2 align-top">
                  <td className="px-3 py-2">
                    <Link className="font-bold text-teal-dark underline" href={`/admin/applicants/${r.applicationId}`}>{r.name || "No name yet"}</Link>
                  </td>
                  <td className="px-3 py-2">
                    {r.orgId ? (
                      <Link className="text-teal-dark underline" href={`/admin/outreach/partners/${r.orgId}`}>{r.schoolName}</Link>
                    ) : (
                      r.schoolName || <span className="text-xs">None given</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {r.isPartner ? (
                      <span className="rounded-full bg-green-tint3 px-2 py-0.5 text-xs font-bold text-green-dark">Partner{r.orgStatus ? `: ${r.orgStatus}` : ""}</span>
                    ) : (
                      <span className="text-xs">{r.orgStatus ? r.orgStatus : "Not a partner"}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{r.graduationYear ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-grey-tint3 px-2 py-0.5 text-xs font-bold" title={SEGMENT_LABELS[r.segment]}>{SEGMENT_NAMES[r.segment]}</span>
                  </td>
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
