"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import {
  addLiftoffNote,
  archiveLiftoff,
  dismissLiftoffDuplicates,
  keepLiftoffDuplicate,
  reopenLiftoffFlag,
  resolveLiftoffFlag,
  restoreLiftoff,
  saveLiftoffRules,
  setLiftoffStatus,
  syncNow,
} from "@/app/(admin)/admin/liftoff/actions";
import type { LiftoffFormState } from "@/utils/liftoff/form-state";
import {
  LIFTOFF_ARCHIVE_LABELS,
  LIFTOFF_STATUSES,
  LIFTOFF_STATUS_LABELS,
  STAFF_LIFTOFF_ARCHIVE_REASONS,
  type LiftoffRules,
  type LiftoffStatus,
} from "@/utils/liftoff/options";
import { Alert, SelectField, SubmitButton } from "@/components/forms";
import { formatDate, formatDateTime } from "@/utils/dates";

const smallButton =
  "rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark " +
  "hover:bg-grey-tint4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark disabled:opacity-60";

function Result({ state }: { state: LiftoffFormState }) {
  if (state.error) return <Alert tone="error">{state.error}</Alert>;
  if (state.success) return <Alert tone="success">{state.success}</Alert>;
  return null;
}

/** "Sync now" — re-reads the Sheet immediately. */
export function SyncButton() {
  const [pending, start] = useTransition();
  const [state, setState] = useState<LiftoffFormState>({});
  return (
    <div>
      <button
        type="button"
        className={smallButton}
        disabled={pending}
        onClick={() => start(async () => setState(await syncNow()))}
      >
        {pending ? "Syncing…" : "Sync now"}
      </button>
      {(state.error || state.success) && (
        <div className="mt-3">
          <Result state={state} />
        </div>
      )}
    </div>
  );
}

export function StatusForm({ id, status }: { id: string; status: LiftoffStatus }) {
  const [state, action] = useActionState(setLiftoffStatus.bind(null, id), {});
  return (
    <form action={action}>
      <Result state={state} />
      <SelectField
        label="Pipeline status"
        name="status"
        defaultValue={status}
        options={LIFTOFF_STATUSES.map((s) => ({ value: s, label: LIFTOFF_STATUS_LABELS[s] }))}
      />
      <SubmitButton pendingLabel="Saving…">Update status</SubmitButton>
    </form>
  );
}

export function LiftoffNotes({
  id,
  notes,
}: {
  id: string;
  notes: { id: string; body: string; createdAt: string; author: string }[];
}) {
  const [state, action] = useActionState(addLiftoffNote.bind(null, id), {});
  return (
    <>
      <Result state={state} />
      <form action={action} className="mb-6">
        <label className="block font-bold" htmlFor="liftoff-note">
          Add a note
        </label>
        <textarea
          id="liftoff-note"
          name="body"
          rows={3}
          className="mb-3 mt-1 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base"
        />
        <SubmitButton pendingLabel="Saving…">Add note</SubmitButton>
      </form>
      {notes.length === 0 ? (
        <p className="text-xs">No notes yet.</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-md border border-grey-tint2 px-3 py-3">
              <p className="whitespace-pre-line">{n.body}</p>
              <p className="mt-1 text-xs text-grey">
                {n.author} · {formatDateTime(n.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function LiftoffArchivePanel({
  id,
  archivedAt,
  reason,
  note,
}: {
  id: string;
  archivedAt: string | null;
  reason: string | null;
  note: string | null;
}) {
  const [state, action] = useActionState(archiveLiftoff.bind(null, id), {});
  const [restoreState, setRestoreState] = useState<LiftoffFormState>({});
  const [pending, start] = useTransition();

  if (archivedAt) {
    return (
      <>
        <Result state={restoreState} />
        <p className="mb-3">
          Archived {formatDate(archivedAt)} —{" "}
          {LIFTOFF_ARCHIVE_LABELS[reason as keyof typeof LIFTOFF_ARCHIVE_LABELS] ?? reason}
          {note ? `: ${note}` : ""}
        </p>
        <button
          type="button"
          className={smallButton}
          disabled={pending}
          onClick={() => start(async () => setRestoreState(await restoreLiftoff(id)))}
        >
          {pending ? "Restoring…" : "Restore to active list"}
        </button>
      </>
    );
  }
  return (
    <form action={action}>
      <Result state={state} />
      <p className="mb-3 text-xs">
        Archiving hides the application from the active list and counts. Nothing is deleted; it can be restored.
      </p>
      <SelectField
        label="Reason"
        name="reason"
        placeholder="Choose a reason…"
        options={STAFF_LIFTOFF_ARCHIVE_REASONS.map((r) => ({ value: r, label: LIFTOFF_ARCHIVE_LABELS[r] }))}
      />
      <label className="block font-bold" htmlFor="archive-note">
        Note (required for “Other”)
      </label>
      <input
        id="archive-note"
        name="note"
        className="mb-3 mt-1 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base"
      />
      <SubmitButton pendingLabel="Archiving…">Archive</SubmitButton>
    </form>
  );
}

export function LiftoffDuplicateGroup({
  people,
}: {
  people: { id: string; name: string; email: string | null; submitted_at: string | null; status: LiftoffStatus }[];
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<LiftoffFormState>({});
  const ids = people.map((p) => p.id);
  return (
    <div className="rounded-md border border-grey-tint2 bg-white p-3">
      <Result state={state} />
      <ul className="mb-3 space-y-1">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3">
            <span>
              <Link className="font-bold text-teal-dark underline" href={`/admin/liftoff/${p.id}`}>
                {p.name}
              </Link>{" "}
              <span className="text-xs">
                {p.email} · submitted {p.submitted_at ? formatDate(p.submitted_at) : "—"} ·{" "}
                {LIFTOFF_STATUS_LABELS[p.status]}
              </span>
            </span>
            <button
              type="button"
              className={smallButton}
              disabled={pending}
              onClick={() => start(async () => setState(await keepLiftoffDuplicate(p.id, ids)))}
            >
              Keep this one
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={smallButton}
        disabled={pending}
        onClick={() => start(async () => setState(await dismissLiftoffDuplicates(ids)))}
      >
        Not the same person
      </button>
    </div>
  );
}

export function LiftoffRulesForm({ rules }: { rules: LiftoffRules }) {
  const [state, action] = useActionState(saveLiftoffRules, {});
  const input =
    "mt-1 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base";
  return (
    <form action={action}>
      <Result state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="block font-bold" htmlFor="minAge">Minimum age</label>
          <input id="minAge" name="minAge" type="number" defaultValue={rules.minAge} className={input} />
        </div>
        <div>
          <label className="block font-bold" htmlFor="maxAge">Maximum age</label>
          <input id="maxAge" name="maxAge" type="number" defaultValue={rules.maxAge} className={input} />
        </div>
        <div>
          <label className="block font-bold" htmlFor="ageAsOf">Age measured on</label>
          <input id="ageAsOf" name="ageAsOf" type="date" defaultValue={rules.ageAsOf} className={input} />
          <p className="mt-1 text-xs">The LiftOff start date. Blank = today.</p>
        </div>
      </div>
      <div className="mt-3 mb-3">
        <label className="block font-bold" htmlFor="localZipPrefixes">
          “Philly area” zip codes (first 3 digits)
        </label>
        <input
          id="localZipPrefixes"
          name="localZipPrefixes"
          defaultValue={rules.localZipPrefixes.join(", ")}
          className={input}
        />
        <p className="mt-1 text-xs">
          Anyone whose zip starts with something else is flagged. Default covers Philadelphia, the
          four suburban PA counties, South Jersey and northern Delaware.
        </p>
      </div>
      <SubmitButton pendingLabel="Saving…">Save review rules</SubmitButton>
    </form>
  );
}

const FILE_KIND_LABELS = { resume: "Resume", transcript: "Transcript", file: "File" } as const;
const SHOWABLE = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.google-apps.document",
];
const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Resume/transcript viewer: pick a file, see it right on the profile. Files
 * stream through /admin/liftoff/files/[id] (staff-only) from the LiftOff
 * Drive folder, so nobody needs a JotForm or Drive login.
 */
export function LiftoffFileViewer({
  files,
}: {
  files: { id: string; name: string; mimeType: string; kind: keyof typeof FILE_KIND_LABELS }[];
}) {
  const [selected, setSelected] = useState(files[0]?.id ?? "");
  const file = files.find((f) => f.id === selected);
  const src = file ? `/admin/liftoff/files/${encodeURIComponent(file.id)}` : "";
  const showable = file ? SHOWABLE.includes(file.mimeType) : false;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3" role="group" aria-label="Files">
        {files.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={f.id === selected}
            onClick={() => setSelected(f.id)}
            className={`rounded-md border px-3 py-1 text-xs font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark ${
              f.id === selected
                ? "border-teal-dark bg-teal-dark text-white"
                : "border-grey-tint1 bg-white text-teal-dark hover:bg-grey-tint4"
            }`}
          >
            {FILE_KIND_LABELS[f.kind]}: {f.name}
          </button>
        ))}
      </div>
      {file && (
        <>
          <p className="mb-3 flex flex-wrap gap-3 text-xs">
            <a className="font-bold text-teal-dark underline" href={src} target="_blank" rel="noreferrer">
              Open in a new tab
            </a>
            <a className="font-bold text-teal-dark underline" href={`${src}?download=1`}>
              Download
            </a>
          </p>
          {showable ? (
            <iframe
              key={file.id}
              src={src}
              title={`${FILE_KIND_LABELS[file.kind]}: ${file.name}`}
              // Word files arrive as converted HTML: no scripts, no navigation.
              sandbox={file.mimeType === WORD ? "allow-popups allow-popups-to-escape-sandbox" : undefined}
              className="h-[75vh] w-full rounded-md border border-grey-tint2 bg-white"
            />
          ) : (
            <p className="text-xs">This file type can’t be shown in the page — use Download.</p>
          )}
        </>
      )}
    </div>
  );
}

/** One open review flag, with a "Mark resolved" form that needs a note. */
export function LiftoffOpenFlag({
  id,
  kind,
  label,
  detail,
}: {
  id: string;
  kind: string;
  label: string;
  detail: string;
}) {
  const [state, action] = useActionState(resolveLiftoffFlag.bind(null, id, kind), {});
  return (
    <li className="mb-3">
      <strong>{label}:</strong> {detail}
      <details className="mt-1">
        <summary className="cursor-pointer text-xs font-bold text-teal-dark underline">Mark resolved</summary>
        <form action={action} className="mt-3">
          <Result state={state} />
          <label className="block text-xs font-bold" htmlFor={`flag-note-${kind}`}>
            What did you find, and what’s the plan?
          </label>
          <input
            id={`flag-note-${kind}`}
            name="note"
            required
            className="mb-3 mt-1 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base"
          />
          <SubmitButton pendingLabel="Saving…">Resolve flag</SubmitButton>
        </form>
      </details>
    </li>
  );
}

/** A flag staff resolved, with who/when/why and a way to reopen it. */
export function LiftoffResolvedFlag({
  id,
  kind,
  label,
  detail,
  note,
  resolvedAt,
  resolvedBy,
}: {
  id: string;
  kind: string;
  label: string;
  detail: string;
  note: string;
  resolvedAt: string;
  resolvedBy: string;
}) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<LiftoffFormState>({});
  return (
    <li className="mb-3">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <span className="font-bold">✓ {label}</span> <span className="text-xs">({detail})</span>
      <span className="block text-xs">
        Resolved by {resolvedBy}, {formatDate(resolvedAt)}: “{note}”{" "}
        <button
          type="button"
          className="font-bold text-teal-dark underline disabled:opacity-60"
          disabled={pending}
          onClick={() => start(async () => setState(await reopenLiftoffFlag(id, kind)))}
        >
          {pending ? "Reopening…" : "Reopen"}
        </button>
      </span>
    </li>
  );
}
