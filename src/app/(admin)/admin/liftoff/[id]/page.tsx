import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLiftoffList, getLiftoffProfile, parseLiftoffFilters } from "@/utils/liftoff/data";
import { getApplicantFiles, type ApplicantFile } from "@/utils/liftoff/files";
import { liftoffSyncConfigured } from "@/utils/liftoff/sync";
import { LIFTOFF_STATUS_LABELS } from "@/utils/liftoff/options";
import { FLAG_LABELS } from "@/utils/liftoff/flags";
import { formatDate, formatDateTime } from "@/utils/dates";
import {
  LiftoffArchivePanel,
  LiftoffFileViewer,
  LiftoffNotes,
  LiftoffOpenFlag,
  LiftoffResolvedFlag,
  StatusForm,
} from "@/components/admin/liftoff-forms";
import { LiftoffEmailHistory } from "@/components/admin/liftoff-email-forms";

export const metadata: Metadata = { title: "LiftOff applicant — Launchpad Admin" };
export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
      <h2 className="mb-6 text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

// Answers grouped for reading. Matched by the START of the Sheet header, so
// small JotForm wording changes don't drop a question; anything unmatched
// lands in "Other answers" — nothing in the Sheet is ever hidden.
const SECTIONS: { title: string; starts: string[]; collapsed?: boolean; note?: string }[] = [
  {
    title: "Contact",
    starts: ["email", "phone number", "date of birth", "home address - street address", "home address - city", "home address - state", "home address - postal"],
  },
  {
    title: "Education & experience",
    starts: [
      "what’s your highest level of education",
      "what year did you graduate high school",
      "where did you graduate high school",
      "where did you attend college",
      "what was your major",
      "which of the following best describes you",
      "which of the following skills",
      "which of the following have you done",
      "please share the specific courses",
      "include a link for your github",
      "which of the following commitments",
    ],
  },
  {
    title: "Short answers",
    starts: ["in around 150 words, why", "in around 150 words, describe"],
  },
  {
    title: "JotForm file links (sign in to JotForm required)",
    starts: ["please upload your resume", "upload your unofficial"],
  },
  {
    title: "Demographics & income",
    collapsed: true,
    note: "For funder reporting only — never used in review decisions.",
    starts: [
      "what gender identity",
      "what are your preferred pronouns",
      "what category/categories",
      "were you claimed as a dependent",
      "what was the total income of your household",
      "what was your total income",
      "how many people live with you",
      "did either of your parents attend college",
    ],
  },
  { title: "Other", starts: ["how did you hear about launchpad"] },
];

// Shown elsewhere on the page (name in the header) or pure plumbing.
const SKIP = [
  "full legal name",
  "preferred name",
  "submission date",
  "submission id",
  "submission url",
  "home address - street address line 2",
];

const norm = (h: string) => h.trim().toLowerCase().replace(/'/g, "’");

function Answer({ label, value }: { label: string; value: string }) {
  const isLink = /^https?:\/\//.test(value);
  return (
    <div className="mb-3">
      <dt className="text-xs font-bold text-grey">{label}</dt>
      <dd className="whitespace-pre-line break-words">
        {isLink ? (
          <a className="text-teal-dark underline" href={value} target="_blank" rel="noreferrer noopener">
            {decodeURIComponent(value.split("/").pop() || value)}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

const ACTIVITY_LABELS: Record<string, string> = {
  "liftoff.status": "Status changed",
  "liftoff.archive": "Archived",
  "liftoff.restore": "Restored",
  "liftoff.flag_resolve": "Flag resolved",
  "liftoff.flag_reopen": "Flag reopened",
  "note.edit": "Note edited",
  "note.remove": "Note removed",
};

export default async function LiftoffProfilePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  // Previous/Next walk the list this profile was opened from (same filters,
  // same order). Opened any other way, they walk the default active list.
  const sp = await searchParams;
  const filters = parseLiftoffFilters(sp);
  // Where this profile sat in the list when it was opened. If a status change
  // has since dropped it from a status-filtered list, Previous/Next carry on
  // from that spot instead of disappearing.
  const at = Number(Array.isArray(sp.at) ? sp.at[0] : sp.at);
  const listQs = (() => {
    const qs = new URLSearchParams();
    if (filters.q) qs.set("q", filters.q);
    if (filters.status) qs.set("status", filters.status);
    if (filters.flag) qs.set("flag", filters.flag);
    if (filters.view !== "active") qs.set("view", filters.view);
    const str = qs.toString();
    return str ? `?${str}` : "";
  })();
  const { rows: listRows } = await getLiftoffList(filters);
  const found = listRows.findIndex((r) => r.id === id);
  const dropped = found === -1 && Number.isInteger(at) && at >= 0 && listRows.length > 0;
  const pos = found >= 0 ? found : dropped ? Math.min(at, listRows.length) : -1;
  const prev = pos > 0 ? listRows[pos - 1] : null;
  const next = found >= 0 ? (listRows[pos + 1] ?? null) : dropped ? (listRows[pos] ?? null) : null;
  const linkTo = (r: { id: string }) => {
    const i = listRows.findIndex((x) => x.id === r.id);
    return `/admin/liftoff/${r.id}${listQs ? `${listQs}&` : "?"}at=${i}`;
  };
  const profile = await getLiftoffProfile(id);
  if (!profile) notFound();
  const { app, flags, resolvedFlags } = profile;

  // Resume/transcript from the LiftOff Drive folder. A Drive problem shows as
  // a message in the card — it never takes the profile down.
  let files: ApplicantFile[] = [];
  let filesError = "";
  if (liftoffSyncConfigured()) {
    try {
      files = await getApplicantFiles(app);
    } catch (e) {
      filesError = e instanceof Error ? e.message : "Couldn't reach Google Drive.";
    }
  } else {
    filesError = "Google isn't connected yet.";
  }

  const entries = Object.entries(app.answers);
  const used = new Set<string>();
  const sections = SECTIONS.map((s) => {
    const items = entries.filter(([h]) => {
      const n = norm(h);
      if (SKIP.some((k) => n.startsWith(k))) return false;
      return s.starts.some((k) => n.startsWith(k));
    });
    items.forEach(([h]) => used.add(h));
    return { ...s, items };
  });
  const other = entries.filter(
    ([h]) => !used.has(h) && !SKIP.some((k) => norm(h).startsWith(k)),
  );
  const street = [app.answers["Home Address - Street Address"], app.answers["Home Address - Street Address Line 2"]]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      <nav aria-label="Applicant navigation" className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Link className="text-xs font-bold text-teal-dark underline" href={`/admin/liftoff${listQs}`}>
          ← Back to the list
        </Link>
        {pos >= 0 && (
          <span className="flex items-center gap-3 text-xs">
            {prev ? (
              <Link
                className="rounded-md border border-grey-tint1 bg-white px-3 py-1 font-bold text-teal-dark hover:bg-grey-tint4"
                href={linkTo(prev)}
                title={prev.name}
              >
                ← Previous
              </Link>
            ) : (
              <span className="rounded-md border border-grey-tint2 px-3 py-1 text-grey">← Previous</span>
            )}
            <span>
              {found >= 0 ? `${pos + 1} of ${listRows.length}` : "No longer in this filtered list"}
            </span>
            {next ? (
              <Link
                className="rounded-md border border-grey-tint1 bg-white px-3 py-1 font-bold text-teal-dark hover:bg-grey-tint4"
                href={linkTo(next)}
                title={next.name}
              >
                Next →
              </Link>
            ) : (
              <span className="rounded-md border border-grey-tint2 px-3 py-1 text-grey">Next →</span>
            )}
          </span>
        )}
      </nav>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">
          {profile.name}
          {app.preferred_name && app.preferred_name !== app.first_name && (
            <span className="text-lg font-normal"> (goes by {app.preferred_name})</span>
          )}
        </h1>
        <p className="text-xs">
          LiftOff · submitted {app.submitted_at ? formatDateTime(app.submitted_at) : "—"} ·{" "}
          {LIFTOFF_STATUS_LABELS[app.status]}
          {profile.age !== null && ` · age ${profile.age}`}
          {app.answers["Submission URL"] && (
            <>
              {" · "}
              <a className="text-teal-dark underline" href={app.answers["Submission URL"]} target="_blank" rel="noreferrer noopener">
                Open in JotForm
              </a>
            </>
          )}
        </p>
        {app.archived_at && (
          <p className="mt-3 inline-block rounded-full bg-grey-tint3 px-3 py-1 text-xs font-bold">Archived</p>
        )}
        {app.missing_from_sheet_at && (
          <p className="mt-3 text-xs">
            This submission was removed from the Sheet on {formatDate(app.missing_from_sheet_at)}. It’s kept here so
            notes and history aren’t lost.
          </p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {flags.length > 0 && (
            <section className="mb-6 rounded-lg border border-orange-dark bg-orange-tint3 p-6">
              <h2 className="mb-3 text-lg font-bold">Review flags</h2>
              <ul>
                {flags.map((f) => (
                  <LiftoffOpenFlag key={f.kind} id={app.id} kind={f.kind} label={f.label} detail={f.detail} />
                ))}
              </ul>
              <p className="mt-3 text-xs">
                Flags prompt a closer look; they don’t change status. Once you’ve talked it through and have a plan,
                mark the flag resolved.
              </p>
            </section>
          )}
          {resolvedFlags.length > 0 && (
            <section className="mb-6 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
              <h2 className="mb-3 text-lg font-bold">Resolved flags</h2>
              <ul>
                {resolvedFlags.map((f) => (
                  <LiftoffResolvedFlag
                    key={f.kind}
                    id={app.id}
                    kind={f.kind}
                    label={f.label}
                    detail={f.detail}
                    note={f.note}
                    resolvedAt={f.resolvedAt}
                    resolvedBy={f.resolvedBy}
                  />
                ))}
              </ul>
            </section>
          )}

          <Card title="Resume & transcript">
            {filesError ? (
              <p className="text-xs">Files couldn’t be loaded: {filesError}</p>
            ) : files.length === 0 ? (
              <p className="text-xs">
                No files for this applicant in the LiftOff Drive folder (matched by name and date of
                birth). Submissions from before the Drive integration only have JotForm links, below.
              </p>
            ) : (
              <LiftoffFileViewer
                files={files.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, kind: f.kind }))}
              />
            )}
          </Card>

          {sections.map((s) =>
            s.items.length === 0 ? null : s.collapsed ? (
              <details key={s.title} className="mb-6 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
                <summary className="cursor-pointer text-lg font-bold">{s.title}</summary>
                {s.note && <p className="mt-3 text-xs">{s.note}</p>}
                <dl className="mt-6">
                  {s.items.map(([h, v]) => (
                    <Answer key={h} label={h} value={v} />
                  ))}
                </dl>
              </details>
            ) : (
              <Card key={s.title} title={s.title}>
                <dl>
                  {s.title === "Contact" && street && <Answer label="Home address" value={street} />}
                  {s.items
                    .filter(([h]) => !(s.title === "Contact" && norm(h).startsWith("home address - street")))
                    .map(([h, v]) => (
                      <Answer key={h} label={h} value={v} />
                    ))}
                </dl>
              </Card>
            ),
          )}
          {other.length > 0 && (
            <Card title="Other answers">
              <dl>
                {other.map(([h, v]) => (
                  <Answer key={h} label={h} value={v} />
                ))}
              </dl>
            </Card>
          )}
        </div>

        <div>
          <Card title="Status">
            <StatusForm id={app.id} status={app.status} />
          </Card>
          <Card title="Email">
            {app.email && !app.archived_at ? (
              <Link
                href={`/admin/liftoff/email?id=${app.id}`}
                className="mb-6 inline-block rounded-md bg-teal-dark px-3 py-3 text-base font-bold text-white hover:brightness-110"
              >
                Send an email
              </Link>
            ) : (
              <p className="mb-6 text-xs">
                {app.archived_at ? "Restore this application to email them." : "No email address on file."}
              </p>
            )}
            <LiftoffEmailHistory emails={profile.emails} />
          </Card>
          <Card title="Staff notes">
            <LiftoffNotes id={app.id} notes={profile.notes} />
          </Card>
          <Card title="Archive">
            <LiftoffArchivePanel
              id={app.id}
              archivedAt={app.archived_at}
              reason={app.archive_reason}
              note={app.archive_note}
            />
          </Card>
          <Card title="Activity">
            {profile.activity.length === 0 ? (
              <p className="text-xs">No staff changes yet.</p>
            ) : (
              <ul className="space-y-3 text-xs">
                {profile.activity.map((a) => {
                  const after = (a.after ?? {}) as { status?: string; reason?: string; kind?: string };
                  const detail = after.status
                    ? LIFTOFF_STATUS_LABELS[after.status as keyof typeof LIFTOFF_STATUS_LABELS] ?? after.status
                    : after.kind
                      ? FLAG_LABELS[after.kind as keyof typeof FLAG_LABELS] ?? after.kind
                      : after.reason ?? "";
                  return (
                    <li key={a.id}>
                      <strong>{ACTIVITY_LABELS[a.action] ?? a.action}</strong>
                      {detail ? ` → ${detail}` : ""}
                      <span className="block text-grey">
                        {a.actor} · {formatDateTime(a.at)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
