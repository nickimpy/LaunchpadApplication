"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import {
  saveLiftoffTemplate,
  sendLiftoffEmail,
  setLiftoffStatusBulk,
  setLiftoffTemplateArchived,
} from "@/app/(admin)/admin/liftoff/actions";
import type { LiftoffFormState } from "@/utils/liftoff/form-state";
import {
  LIFTOFF_EMAIL_STATUS_LABELS,
  LIFTOFF_MERGE_FIELDS,
  checkLiftoffEmail,
  fillMergeFields,
  type LiftoffEmailStatus,
  type MergePerson,
} from "@/utils/liftoff/email";
import { LIFTOFF_STATUSES, LIFTOFF_STATUS_LABELS } from "@/utils/liftoff/options";
import { Alert, SubmitButton } from "@/components/forms";
import { formatDateTime } from "@/utils/dates";

const input =
  "mt-1 block w-full rounded-md border border-grey-tint1 bg-white px-3 py-3 text-base " +
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark";
const smallButton =
  "rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark " +
  "hover:bg-grey-tint4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark disabled:opacity-60";

function Result({ state }: { state: LiftoffFormState }) {
  if (state.error) return <Alert tone="error">{state.error}</Alert>;
  if (state.success) return <Alert tone="success">{state.success}</Alert>;
  return null;
}

function MergeFieldHelp() {
  return (
    <p className="mb-6 text-xs">
      Merge fields, filled in for each person:{" "}
      {Object.entries(LIFTOFF_MERGE_FIELDS).map(([k, v], i) => (
        <span key={k}>
          {i > 0 && " · "}
          <code title={v}>{`{{${k}}}`}</code>
        </span>
      ))}
      . Anything in [square brackets] must be filled in before it will send.
    </p>
  );
}

type Template = { id: string; name: string; subject: string; body: string };
type Person = MergePerson & { id: string; name: string };

/** Compose and send one email to one or more applicants, with a live preview. */
export function LiftoffComposeForm({
  recipients,
  templates,
  backHref,
}: {
  recipients: Person[];
  templates: Template[];
  backHref: string;
}) {
  const [state, action, sending] = useActionState(sendLiftoffEmail, {});
  const [, startTransition] = useTransition();
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [previewIdx, setPreviewIdx] = useState(0);
  const preview = recipients[Math.min(previewIdx, recipients.length - 1)];
  const problem = subject || body ? checkLiftoffEmail(subject, body) : null;
  const n = recipients.length;

  if (state.success) {
    return (
      <>
        <Result state={state} />
        <Link className="font-bold text-teal-dark underline" href={backHref}>
          ← Back
        </Link>
      </>
    );
  }

  return (
    // Submitted by hand rather than through `action=`: React 19 resets a form
    // after its action runs, which would wipe a message that failed to send.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (sending) return;
        if (n > 1 && !window.confirm(`Send this email to ${n} people?`)) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <Result state={state} />
      {recipients.map((r) => (
        <input key={r.id} type="hidden" name="id" value={r.id} />
      ))}
      <input type="hidden" name="template_id" value={templateId} />

      <label className="mb-6 block">
        <span className="block font-bold">Start from a template</span>
        <select
          className={input}
          value={templateId}
          onChange={(e) => {
            const t = templates.find((x) => x.id === e.target.value);
            setTemplateId(e.target.value);
            if (t) {
              setSubject(t.subject);
              setBody(t.body);
            }
          }}
        >
          <option value="">Blank message</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs">
          Changes here only affect this email.{" "}
          <Link className="text-teal-dark underline" href="/admin/liftoff/templates">
            Edit templates
          </Link>
        </span>
      </label>

      <label className="mb-6 block">
        <span className="block font-bold">Subject</span>
        <input name="subject" required className={input} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label className="mb-3 block">
        <span className="block font-bold">Message</span>
        <textarea
          name="body"
          required
          rows={12}
          className={input}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <MergeFieldHelp />

      <label className="mb-6 block">
        <span className="block font-bold">
          After sending, set status to <span className="font-normal text-grey">(optional)</span>
        </span>
        <select name="then_status" className={input} defaultValue="">
          <option value="">Don’t change status</option>
          {LIFTOFF_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LIFTOFF_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs">Only applies to people whose email actually went out.</span>
      </label>

      {(subject || body) && preview && (
        <section className="mb-6 rounded-lg border border-grey-tint2 bg-grey-tint4 p-6" aria-label="Preview">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold">Preview — what {preview.name} will get</h2>
            {n > 1 && (
              <select
                aria-label="Preview for"
                className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs"
                value={previewIdx}
                onChange={(e) => setPreviewIdx(Number(e.target.value))}
              >
                {recipients.map((r, i) => (
                  <option key={r.id} value={i}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="text-xs">To: {preview.email}</p>
          <p className="mb-3 text-xs">Subject: {fillMergeFields(subject, preview)}</p>
          <div className="whitespace-pre-line rounded-md bg-white p-3">{fillMergeFields(body, preview)}</div>
        </section>
      )}

      {problem && <p className="mb-3 text-xs font-bold text-orange-dark">{problem}</p>}
      <button
        type="submit"
        disabled={sending}
        className="rounded-md bg-teal-dark px-6 py-3 text-base font-bold text-white hover:brightness-110 disabled:opacity-60"
      >
        {sending ? "Sending…" : n === 1 ? `Send to ${recipients[0].name}` : `Send to ${n} people`}
      </button>
    </form>
  );
}

/** Edit (or, with no template, add) an email template. */
export function LiftoffTemplateForm({ template }: { template?: Template }) {
  const [state, action] = useActionState(saveLiftoffTemplate.bind(null, template?.id ?? null), {});
  const id = template?.id ?? "new";
  return (
    <form action={action}>
      <Result state={state} />
      <label className="mb-6 block">
        <span className="block font-bold">Template name (staff only)</span>
        <input name="name" required className={input} defaultValue={template?.name} id={`name-${id}`} />
      </label>
      <label className="mb-6 block">
        <span className="block font-bold">Subject</span>
        <input name="subject" required className={input} defaultValue={template?.subject} />
      </label>
      <label className="mb-3 block">
        <span className="block font-bold">Message</span>
        <textarea name="body" required rows={10} className={input} defaultValue={template?.body} />
      </label>
      <MergeFieldHelp />
      <SubmitButton pendingLabel="Saving…">{template ? "Save template" : "Add template"}</SubmitButton>
    </form>
  );
}

export function LiftoffTemplateArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const [pending, start] = useTransition();
  const [state, setState] = useState<LiftoffFormState>({});
  return (
    <>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <button
        type="button"
        className={smallButton}
        disabled={pending}
        onClick={() => start(async () => setState(await setLiftoffTemplateArchived(id, !archived)))}
      >
        {archived ? "Restore" : "Archive"}
      </button>
    </>
  );
}

/** Checkbox that ticks every applicant checkbox (name="id") in its form. */
export function SelectAllCheckbox() {
  return (
    <input
      type="checkbox"
      aria-label="Select all"
      onChange={(e) => {
        e.currentTarget.form
          ?.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name="id"]')
          .forEach((box) => (box.checked = e.currentTarget.checked));
      }}
    />
  );
}

/** Sent-email history on a profile; each message expands to its full text. */
export function LiftoffEmailHistory({
  emails,
}: {
  emails: {
    id: string;
    recipient: string;
    subject: string;
    body: string;
    status: LiftoffEmailStatus;
    error: string | null;
    sentAt: string;
    sentBy: string;
  }[];
}) {
  if (emails.length === 0) return <p className="text-xs">No emails sent from the dashboard yet.</p>;
  return (
    <ul className="space-y-3">
      {emails.map((e) => (
        <li key={e.id} className="rounded-md border border-grey-tint2 px-3 py-3">
          <details>
            <summary className="cursor-pointer font-bold">{e.subject}</summary>
            <p className="mt-3 text-xs">To: {e.recipient}</p>
            <p className="mt-3 whitespace-pre-line text-xs">{e.body}</p>
          </details>
          <p className="mt-1 text-xs text-grey">
            {e.status !== "sent" && (
              <strong className="text-orange-dark">{LIFTOFF_EMAIL_STATUS_LABELS[e.status]} · </strong>
            )}
            {e.sentBy} · {formatDateTime(e.sentAt)}
          </p>
          {e.error && <p className="mt-1 text-xs text-orange-dark">{e.error}</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * The bar above the list: act on the ticked applicants. "Email selected"
 * submits the list's own GET form (to the compose screen); "Set status" posts
 * the same ticked boxes to a server action instead.
 */
export function LiftoffBulkBar() {
  const [state, action, pending] = useActionState(setLiftoffStatusBulk, {});
  return (
    <div className="mb-3">
      <Result state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={smallButton}>
          Email selected
        </button>
        <span aria-hidden="true" className="text-grey-tint1">|</span>
        <label className="flex items-center gap-1 text-xs font-bold">
          Set status to
          <select name="bulk_status" defaultValue="" className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs">
            <option value="">Choose…</option>
            {LIFTOFF_STATUSES.map((s) => (
              <option key={s} value={s}>
                {LIFTOFF_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" formAction={action} disabled={pending} className={smallButton}>
          {pending ? "Updating…" : "Update ticked"}
        </button>
        <span className="text-xs">Tick applicants below first.</span>
      </div>
    </div>
  );
}
