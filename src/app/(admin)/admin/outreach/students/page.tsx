import type { Metadata } from "next";
import { getStudentSegments } from "@/utils/hub/students";
import { NUDGE_SEGMENTS, type NudgeSegment } from "@/utils/hub/segments";
import { parseSort } from "@/utils/hub/student-sort";
import { StudentsView } from "@/components/admin/outreach-students";

export const metadata: Metadata = { title: "Students | Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Students: applicants in the active pipeline, one row each, with the short-answer nudge group they fall in (see the Key).
 * Click a column heading to sort; pick a group from the chips or the Key to filter. Names, school or org, and partner status only:
 * no email or phone is shown or copied here. Student emails cannot be queued from the hub until the privacy decision is made.
 */
export default async function StudentsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const raw = one(sp.segment);
  const segment = (NUDGE_SEGMENTS as readonly string[]).includes(raw ?? "") ? (raw as NudgeSegment) : null;
  const { sort, dir } = parseSort(one(sp.sort), one(sp.dir));
  const data = await getStudentSegments();
  return <StudentsView {...data} segment={segment} sort={sort} dir={dir} />;
}
