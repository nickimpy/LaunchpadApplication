import type { Metadata } from "next";
import Link from "next/link";
import { getLiftoffList, parseLiftoffFilters, type LiftoffFilters } from "@/utils/liftoff/data";
import { liftoffSyncConfigured, syncIfStale, lastSync } from "@/utils/liftoff/sync";
import { serviceAccountEmail } from "@/utils/liftoff/google";
import { LIFTOFF_STATUSES, LIFTOFF_STATUS_LABELS } from "@/utils/liftoff/options";
import { FLAG_LABELS } from "@/utils/liftoff/flags";
import { formatDate, formatDateTime } from "@/utils/dates";
import { Alert } from "@/components/forms";
import {
  LiftoffDuplicateGroup,
  LiftoffRulesForm,
  SyncButton,
} from "@/components/admin/liftoff-forms";
import { PieChart } from "@/components/admin/pie-chart";
import { SelectAllCheckbox } from "@/components/admin/liftoff-email-forms";

export const metadata: Metadata = { title: "LiftOff — Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function href(filters: LiftoffFilters, patch: Partial<LiftoffFilters>) {
  const merged = { ...filters, ...patch };
  const qs = new URLSearchParams();
  if (merged.q) qs.set("q", merged.q);
  if (merged.status) qs.set("status", merged.status);
  if (merged.flag) qs.set("flag", merged.flag);
  if (merged.view !== "active") qs.set("view", merged.view);
  const s = qs.toString();
  return `/admin/liftoff${s ? `?${s}` : ""}`;
}

export default async function LiftoffPage({ searchParams }: { searchParams: SearchParams }) {
  const filters = parseLiftoffFilters(await searchParams);
  const configured = liftoffSyncConfigured();
  // Opening the list pulls new submissions if the last sync is >5 min old.
  const sync = configured ? await syncIfStale() : await lastSync();
  const { rows, counts, duplicateGroups, rules, charts } = await getLiftoffList(filters);

  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-xs font-bold ${
      active ? "bg-teal-dark text-white" : "bg-white text-teal-dark border border-grey-tint1 hover:bg-grey-tint4"
    }`;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">LiftOff applications</h1>
          <p className="text-xs">
            From the LiftOff JotForm’s Google Sheet (read-only).{" "}
            {sync?.at ? `Last synced ${formatDateTime(sync.at)}.` : "Not synced yet."}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <Link
            href="/admin/liftoff/templates"
            className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4"
          >
            Email templates
          </Link>
          {configured && <SyncButton />}
        </div>
      </div>

      {!configured && (
        <Alert tone="info">
          Google isn’t connected yet, so new submissions won’t appear. Add the service account key
          to Vercel as <code>GOOGLE_SERVICE_ACCOUNT_JSON</code> and share the Sheet with the service
          account as Viewer.
        </Alert>
      )}
      {configured && sync && !sync.ok && (
        <Alert tone="error">
          The last sync failed: {sync.error}
          {serviceAccountEmail() ? ` (service account: ${serviceAccountEmail()})` : ""}
        </Alert>
      )}
      {sync?.missingColumns && (
        <Alert tone="info">
          These expected columns weren’t found in the Sheet, so their fields are blank:{" "}
          {sync.missingColumns.join(", ")}. A renamed JotForm question usually causes this.
        </Alert>
      )}

      {/* Pipeline counts — each links to the filtered list. */}
      <nav aria-label="Pipeline" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <Link
          href={href(filters, { status: "", flag: "", view: "active" })}
          className="rounded-lg border border-grey-tint2 bg-white p-3 shadow-sm hover:border-teal-dark"
        >
          <span className="block text-2xl font-bold">{counts.active}</span>
          <span className="text-xs">All active (not denied)</span>
        </Link>
        {LIFTOFF_STATUSES.map((s) => (
          <Link
            key={s}
            href={href(filters, { status: s, view: "active" })}
            aria-current={filters.status === s ? "page" : undefined}
            className={`rounded-lg border bg-white p-3 shadow-sm hover:border-teal-dark ${
              filters.status === s ? "border-teal-dark" : "border-grey-tint2"
            }`}
          >
            <span className="block text-2xl font-bold">{counts.status[s] ?? 0}</span>
            <span className="text-xs">{LIFTOFF_STATUS_LABELS[s]}</span>
          </Link>
        ))}
      </nav>

      <div className="mb-6 grid gap-6 md:grid-cols-2">
        <PieChart
          title="Bachelor’s degree"
          slices={charts.degree}
          note="Applicants not archived or denied. A Master’s or PhD counts as having a bachelor’s."
        />
        <PieChart
          title="Gender"
          slices={charts.gender}
          note="Applicants not archived or denied. For reporting only — never used in review."
        />
      </div>

      {duplicateGroups.length > 0 && filters.view === "active" && (
        <section className="mb-6 rounded-lg border border-orange-dark bg-orange-tint3 p-6">
          <h2 className="mb-3 text-lg font-bold">
            Possible duplicates ({duplicateGroups.length})
          </h2>
          <p className="mb-3 text-xs">
            Same email, or the same date of birth with the same name or phone. Keep one (the others
            are archived as duplicates, not deleted) or mark them as different people.
          </p>
          <div className="space-y-3">
            {duplicateGroups.map((g) => (
              <LiftoffDuplicateGroup
                key={g.map((p) => p.id).join()}
                people={g.map((p) => ({
                  id: p.id,
                  name: p.name,
                  email: p.email,
                  submitted_at: p.submitted_at,
                  status: p.status,
                }))}
              />
            ))}
          </div>
        </section>
      )}

      <form method="get" className="mb-3 flex flex-wrap items-end gap-3" role="search">
        {filters.status && <input type="hidden" name="status" value={filters.status} />}
        {filters.flag && <input type="hidden" name="flag" value={filters.flag} />}
        {filters.view !== "active" && <input type="hidden" name="view" value={filters.view} />}
        <label className="block">
          <span className="block text-xs font-bold">Search</span>
          <input
            name="q"
            defaultValue={filters.q}
            placeholder="Name, email, phone, city…"
            className="mt-1 w-72 rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base"
          />
        </label>
        <button
          type="submit"
          className="rounded-md bg-teal-dark px-3 py-3 text-base font-bold text-white hover:brightness-110"
        >
          Search
        </button>
      </form>

      <div className="mb-3 flex flex-wrap gap-3" aria-label="Filters">
        <Link className={chip(filters.view === "active" && !filters.flag)} href={href(filters, { view: "active", flag: "" })}>
          Active
        </Link>
        <Link className={chip(filters.flag === "any")} href={href(filters, { view: "active", flag: "any" })}>
          Flagged ({counts.flagged})
        </Link>
        {(Object.keys(FLAG_LABELS) as (keyof typeof FLAG_LABELS)[]).map((k) => (
          <Link key={k} className={chip(filters.flag === k)} href={href(filters, { view: "active", flag: k })}>
            {FLAG_LABELS[k]}
          </Link>
        ))}
        <Link className={chip(filters.view === "archived")} href={href(filters, { view: "archived", status: "", flag: "" })}>
          Archived ({counts.archived})
        </Link>
        {(filters.q || filters.status || filters.flag) && (
          <Link className="text-xs font-bold text-teal-dark underline" href="/admin/liftoff">
            Clear filters
          </Link>
        )}
      </div>

      {/* Ticked rows go to the compose screen as ?id=…&id=… (a plain GET form). */}
      <form method="get" action="/admin/liftoff/email" className="mb-9">
        {filters.view === "active" && rows.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4"
            >
              Email selected
            </button>
            <span className="text-xs">Tick applicants below, then email them together (each gets their own copy).</span>
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
          <table className="w-full text-left">
            <caption className="sr-only">LiftOff applications</caption>
            <thead className="border-b border-grey-tint2 bg-grey-tint4 text-xs">
              <tr>
                <th scope="col" className="w-0 px-3 py-3">
                  {filters.view === "active" && <SelectAllCheckbox />}
                </th>
                <th scope="col" className="px-3 py-3">Name</th>
                <th scope="col" className="px-3 py-3">Submitted</th>
                <th scope="col" className="px-3 py-3">Age</th>
                <th scope="col" className="px-3 py-3">Education</th>
                <th scope="col" className="px-3 py-3">Location</th>
                <th scope="col" className="px-3 py-3">Status</th>
                <th scope="col" className="px-3 py-3">Flags</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center">
                    No applications match.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-grey-tint3 align-top last:border-0">
                  <td className="px-3 py-3">
                    {filters.view === "active" && r.email && (
                      <input type="checkbox" name="id" value={r.id} aria-label={`Select ${r.name}`} />
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Link className="font-bold text-teal-dark underline" href={`/admin/liftoff/${r.id}`}>
                      {r.name}
                    </Link>
                    {r.preferred_name && r.preferred_name !== r.first_name && (
                      <span className="text-xs"> ({r.preferred_name})</span>
                    )}
                    <span className="block text-xs">{r.email}</span>
                    {r.possibleDuplicate && (
                      <span className="mt-1 inline-block rounded-full bg-orange-tint3 px-3 py-1 text-xs font-bold text-orange-dark">
                        Possible duplicate
                      </span>
                    )}
                    {r.missing_from_sheet_at && (
                      <span className="mt-1 inline-block rounded-full bg-grey-tint3 px-3 py-1 text-xs font-bold">
                        Removed from Sheet
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">{r.submitted_at ? formatDate(r.submitted_at) : "—"}</td>
                  <td className="px-3 py-3">{r.age ?? "—"}</td>
                  <td className="px-3 py-3 text-xs">{r.education ?? "—"}</td>
                  <td className="px-3 py-3 text-xs">
                    {[r.city, r.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-3 py-3 text-xs font-bold">{LIFTOFF_STATUS_LABELS[r.status]}</td>
                  <td className="px-3 py-3">
                    {r.flags.length === 0 ? (
                      <span className="text-xs">
                        {r.resolvedFlags.length > 0 ? `✓ ${r.resolvedFlags.length} resolved` : "—"}
                      </span>
                    ) : (
                      <ul className="space-y-1">
                        {r.flags.map((f) => (
                          <li key={f.kind}>
                            <span
                              title={f.detail}
                              className="inline-block rounded-full bg-orange-tint3 px-3 py-1 text-xs font-bold text-orange-dark"
                            >
                              ⚑ {f.label}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </form>

      <details className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
        <summary className="cursor-pointer text-lg font-bold">Review rules (what gets flagged)</summary>
        <div className="mt-6">
          <p className="mb-3 text-xs">
            Flags only prompt a closer look — they never change anyone’s status. Applicants are
            flagged when they’re outside the age range, hold a Master’s or PhD, or live outside the
            Philly area.
          </p>
          <LiftoffRulesForm rules={rules} />
        </div>
      </details>
    </>
  );
}
