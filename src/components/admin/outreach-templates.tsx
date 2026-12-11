"use client";

import { useActionState, useMemo, useState } from "react";
import { saveSignature, saveTemplate } from "@/app/(admin)/admin/outreach/templates/actions";
import type { HubFormState } from "@/utils/hub/form-state";
import { FLAG_LABELS, TEMPLATE_AUDIENCES, TEMPLATE_FLAGS, templateProblems } from "@/utils/hub/template-rules";
import { Alert, CheckboxGroup, SelectField, SubmitButton, TextField, Textarea } from "@/components/forms";

export type TemplateFormValues = {
  key: string | null; name: string; audience: string; subject: string; body: string; attachments: string; flags: string[]; notes: string; is_active: boolean;
};

/** Add or edit a template. The same lint the planner runs is shown live and enforced on save. */
export function TemplateForm({ values }: { values: TemplateFormValues }) {
  const [state, action] = useActionState(saveTemplate.bind(null, values.key), {} as HubFormState);
  const [subject, setSubject] = useState(values.subject);
  const [body, setBody] = useState(values.body);
  const problems = useMemo(() => templateProblems(subject, body), [subject, body]);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      {values.key ? (
        <p className="mb-4 text-xs">Key: <b>{values.key}</b> (can&apos;t change: the message log points at it)</p>
      ) : (
        <TextField label="Key" name="key" hint="Lowercase letters, numbers and dashes, like liftoff-intro." error={e.key} />
      )}
      <TextField label="Name" name="name" defaultValue={values.name} error={e.name} />
      <SelectField label="Audience" name="audience" defaultValue={values.audience} options={TEMPLATE_AUDIENCES}
        hint="Only partner templates can be queued for now." error={e.audience} />
      <div className="mb-6">
        <label htmlFor="subject" className="block font-bold">Subject</label>
        <input id="subject" name="subject" value={subject} onChange={(ev) => setSubject(ev.target.value)}
          className="mt-1 w-full rounded-md border border-grey-tint1 px-3 py-2 text-base" aria-describedby="subject-hint" />
        <p id="subject-hint" className="mt-1 text-xs">Starts with Launchpad: or LiftOff:</p>
        {e.subject && <p className="mt-1 text-xs font-bold text-orange-dark">{e.subject}</p>}
      </div>
      <div className="mb-6">
        <label htmlFor="body" className="block font-bold">Body</label>
        <textarea id="body" name="body" rows={12} value={body} onChange={(ev) => setBody(ev.target.value)}
          className="mt-1 w-full rounded-md border border-grey-tint1 px-3 py-2 text-base" aria-describedby="body-hint" />
        <p id="body-hint" className="mt-1 text-xs">
          Tokens: {"{{Greeting}} {{Org}} {{Contact First}} {{Windows}} {{Signature}}"}. End with {"{{Signature}}"}. Links start with https://.
        </p>
        {e.body && <p className="mt-1 text-xs font-bold text-orange-dark">{e.body}</p>}
      </div>
      <div className="mb-6" aria-live="polite">
        {problems.length ? (
          <ul className="list-disc pl-5 text-xs font-bold text-orange-dark">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        ) : (
          <p className="text-xs font-bold text-green-dark">Passes the checks.</p>
        )}
      </div>
      <CheckboxGroup legend="Options" name="flags" defaultValues={values.flags}
        options={TEMPLATE_FLAGS.map((f) => ({ value: f, label: FLAG_LABELS[f] }))} error={e.flags} />
      <TextField label="Attachments" name="attachments" optional defaultValue={values.attachments} hint="Google Drive file ids, separated by commas." error={e.attachments} />
      <Textarea label="Notes for staff" name="notes" optional rows={2} defaultValue={values.notes} error={e.notes} />
      <label className="mb-6 flex items-center gap-2">
        <input type="checkbox" name="is_active" defaultChecked={values.is_active} /> Active (shows in Mail merge)
      </label>
      <SubmitButton pendingLabel="Saving…">{values.key ? "Save template" : "Add template"}</SubmitButton>
    </form>
  );
}

export function SignatureForm({ text, html }: { text: string; html: string }) {
  const [state, action] = useActionState(saveSignature, {} as HubFormState);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      <Textarea label="Plain signature" name="text" rows={4} defaultValue={text} error={e.text} hint="Used in the plain text part of every draft." />
      <Textarea label="HTML signature" name="html" optional rows={4} defaultValue={html} error={e.html}
        hint="Paste Jay's real Gmail signature HTML (logo and table). Leave blank to use the plain one." />
      <SubmitButton pendingLabel="Saving…">Save signature</SubmitButton>
    </form>
  );
}
