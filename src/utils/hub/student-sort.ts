// Outreach Hub: sorting for the Students table. Pure (no server-only, no database), so the page and the tests share it.
// Run the tests with: node --test src/utils/hub/test/student-sort.test.ts

import { NUDGE_SEGMENTS, type NudgeSegment } from "./segments.ts";

export const STUDENT_SORTS = ["name", "school", "partner", "class", "segment", "signin"] as const;
export type StudentSort = (typeof STUDENT_SORTS)[number];
export type SortDir = "asc" | "desc";

export type SortableStudent = {
  firstName: string; lastName: string; schoolName: string; isPartner: boolean; graduationYear: string | null;
  segment: NudgeSegment; lastSignIn: string | null;
};

export const DEFAULT_SORT: { sort: StudentSort; dir: SortDir } = { sort: "segment", dir: "asc" };

export function parseSort(sort: unknown, dir: unknown): { sort: StudentSort; dir: SortDir } {
  const s = (STUDENT_SORTS as readonly string[]).includes(String(sort)) ? (sort as StudentSort) : DEFAULT_SORT.sort;
  const d: SortDir = dir === "desc" ? "desc" : dir === "asc" ? "asc" : s === "signin" ? "desc" : "asc";
  return { sort: s, dir: d };
}

const text = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true });

/** Ascending: A to Z, partners first, earliest class first, segments in key order, oldest sign-in first. "Never" always sorts last. */
function compare(a: SortableStudent, b: SortableStudent, sort: StudentSort): number {
  switch (sort) {
    case "name": return text(a.lastName, b.lastName) || text(a.firstName, b.firstName);
    case "school": return text(a.schoolName, b.schoolName);
    case "partner": return Number(b.isPartner) - Number(a.isPartner);
    case "class": return text(a.graduationYear ?? "", b.graduationYear ?? "");
    case "segment": return NUDGE_SEGMENTS.indexOf(a.segment) - NUDGE_SEGMENTS.indexOf(b.segment);
    case "signin": return (a.lastSignIn ?? "").localeCompare(b.lastSignIn ?? "");
  }
}

export function sortStudents<T extends SortableStudent>(rows: T[], sort: StudentSort, dir: SortDir): T[] {
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    if (sort === "signin") {
      // never signed in goes to the bottom either way
      if (!a.lastSignIn && b.lastSignIn) return 1;
      if (a.lastSignIn && !b.lastSignIn) return -1;
    }
    const c = compare(a, b, sort) * sign;
    return c || text(a.lastName, b.lastName) || text(a.firstName, b.firstName);
  });
}
