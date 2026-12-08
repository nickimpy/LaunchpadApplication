import type { Metadata } from "next";
import Link from "next/link";
import { getOrgList, parseOrgFilters, ORG_STATUSES, ORG_PIPELINES, type OrgFilters } from "@/utils/hub/partners";
import { formatDate } from "@/utils/dates";

export const metadata: Metadata = { title: "Partners — Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function href(f: OrgFilters, patch: Partial<OrgFilters>) {
  const m = { ...f, ...patch };
  const qs = new URLSearchParams();
  if (m.q) qs.set("q", m.q);
  if (m.status) qs.set("status", m.status);
  if (m.pipeline) qs.set("pipeline", m.pipeline);
  if (m.review) qs.set("review", "1");
  const s = qs.toString();
  return `/admin/outreach${s ? `?${s}` : ""}`;
}

/**
 * Outreach Hub: one list of every organization (schools, colleges, community partners), replacing the Partners,
 * LiftOff Hub and LiftOff Pipeline tabs. Read-only for now; editing and the contact log come next.
 */
export default async function PartnersPage({ searchParams }: { searchParams: SearchParams }) {
  const f = parseOrgFilters(await searchParams);
  const { rows, total, reviewCount } = await getOrgList(f);

  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-bold ${
      active ? "bg-teal-dark text-white" : "bg-white text-teal-dark border border-grey-tint1 hover:bg-grey-tint4"
    }`;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Partners</h1>
          <p className="text-xs">
            Every organization in one list. {total} shown{reviewCount ? `, ${reviewCount} flagged for review overall` : ""}.
          </p>
        </div>
        <Link
          href="/admin/outreach/mail-merge"
          className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4"
        >
          Mail merge
        </Link>
      </div>

      <form action="/admin/outreach" className="mb-4 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="q">Search by name</label>
        <input id="q" name="q" defaultValue={f.q} placeholder="Search by name"
          className="w-64 rounded-md border border-grey-tint1 bg-white px-3 py-2 text-base" />
        {f.status && <input type="hidden" name="status" value={f.status} />}
        {f.pipeline && <input type="hidden" name="pipeline" value={f.pipeline} />}
        {f.review && <input type="hidden" name="review" value="1" />}
        <button type="submit" className="rounded-md bg-teal-dark px-4 py-2 text-base font-bold text-white hover:bg-[#07586a]">Search</button>
      </form>

      <div className="mb-2 flex flex-wrap gap-2" aria-label="Program">
        <Link className={chip(!f.pipeline)} href={href(f, { pipeline: "" })}>All programs</Link>
        {ORG_PIPELINES.map((p) => (
          <Link key={p} className={chip(f.pipeline === p)} href={href(f, { pipeline: f.pipeline === p ? "" : p })}>{p}</Link>
        ))}
        <Link className={chip(f.review)} href={href(f, { review: !f.review })}>Needs review</Link>
      </div>
      <div className="mb-6 flex flex-wrap gap-2" aria-label="Status">
        <Link className={chip(!f.status)} href={href(f, { status: "" })}>Any status</Link>
        {ORG_STATUSES.map((s) => (
          <Link key={s} className={chip(f.status === s)} href={href(f, { status: f.status === s ? "" : s })}>{s}</Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <p>No organizations match. If the list is empty for everyone, the import has not been run yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
          <table className="w-full text-left text-base">
            <thead className="bg-grey-tint3 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2">Organization</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Program</th>
                <th className="px-3 py-2">Contacts</th>
                <th className="px-3 py-2">Last touch</th>
                <th className="px-3 py-2">Review</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-grey-tint2 align-top">
                  <td className="px-3 py-2">
                    <Link className="font-bold text-teal-dark underline" href={`/admin/outreach/partners/${r.id}`}>{r.name}</Link>
                    <span className="block text-xs">{r.network}</span>
                  </td>
                  <td className="px-3 py-2">{r.status}</td>
                  <td className="px-3 py-2">{r.pipeline}{r.liftoff_stage ? ` (${r.liftoff_stage})` : ""}</td>
                  <td className="px-3 py-2">
                    {r.contactCount}
                    {r.emailCount === 0 && <span className="ml-2 rounded-full bg-orange-tint3 px-2 py-0.5 text-xs font-bold text-orange-dark">no email</span>}
                  </td>
                  <td className="px-3 py-2">{r.lastTouchAt ? formatDate(r.lastTouchAt) : "None logged"}</td>
                  <td className="px-3 py-2">
                    {r.needs_review ? (
                      <span title={r.review_reason ?? ""} className="rounded-full bg-orange-tint3 px-2 py-0.5 text-xs font-bold text-orange-dark">Review</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
