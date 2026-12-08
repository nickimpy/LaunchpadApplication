"use client";

import { useActionState } from "react";
import { addLogEntry, setContactFlag, setOrgProgram, setOrgStatus } from "@/app/(admin)/admin/outreach/actions";
import type { HubFormState } from "@/utils/hub/form-state";
import {
  LIFTOFF_STAGES, LOG_CHANNELS, LOG_DIRECTIONS, LOG_DIRECTION_LABELS, ORG_PIPELINES, ORG_STATUSES, STATUS_NEEDS_REASON,
} from "@/utils/hub/org-rules";
import { Alert, SelectField, SubmitButton, TextField, Textarea } from "@/components/forms";

const smallButton =
  "rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark " +
  "hover:bg-grey-tint4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-dark disabled:opacity-60";

function Result({ state }: { state: HubFormState }) {
  if (state.error) return <Alert tone="error">{state.error}</Alert>;
  if (state.success) return <Alert tone="success">{state.success}</Alert>;
  return null;
}

export function OrgStatusForm({ orgId, status, reason }: { orgId: string; status: string; reason: string }) {
  const [state, action] = useActionState(setOrgStatus.bind(null, orgId), {});
  return (
    <form action={action}>
      <Result state={state} />
      <SelectField label="Status" name="status" defaultValue={status} options={ORG_STATUSES} error={state.fieldErrors?.status} />
      <Textarea
        label="Reason"
        name="reason"
        rows={2}
        optional
        defaultValue={reason}
        hint={`Required for ${STATUS_NEEDS_REASON.join(", ")}.`}
        error={state.fieldErrors?.reason}
      />
      <SubmitButton pendingLabel="Saving…">Update status</SubmitButton>
    </form>
  );
}

export function OrgProgramForm({ orgId, pipeline, stage }: { orgId: string; pipeline: string; stage: string }) {
  const [state, action] = useActionState(setOrgProgram.bind(null, orgId), {});
  return (
    <form action={action}>
      <Result state={state} />
      <SelectField label="Program" name="pipeline" defaultValue={pipeline} options={ORG_PIPELINES} error={state.fieldErrors?.pipeline} />
      <SelectField
        label="LiftOff stage"
        name="stage"
        optional
        defaultValue={stage}
        options={["", ...LIFTOFF_STAGES].map((s) => ({ value: s, label: s || "No stage" }))}
        hint="Leave blank for Foundations-only organizations."
        error={state.fieldErrors?.stage}
      />
      <SubmitButton pendingLabel="Saving…">Update program</SubmitButton>
    </form>
  );
}

export function LogEntryForm({ orgId }: { orgId: string }) {
  const [state, action] = useActionState(addLogEntry.bind(null, orgId), {});
  const e = state.fieldErrors ?? {};
  return (
    <form action={action}>
      <Result state={state} />
      <div className="grid gap-x-4 md:grid-cols-2">
        <SelectField label="How" name="channel" options={LOG_CHANNELS} error={e.channel} defaultValue="email" />
        <SelectField
          label="Who it came from"
          name="direction"
          options={LOG_DIRECTIONS.map((d) => ({ value: d, label: LOG_DIRECTION_LABELS[d] }))}
          error={e.direction}
          defaultValue="out"
        />
      </div>
      <Textarea label="What happened" name="summary" rows={3} error={e.summary} />
      <div className="grid gap-x-4 md:grid-cols-3">
        <TextField label="Date" name="occurredOn" type="date" optional hint="Blank means now." error={e.occurredOn} />
        <TextField label="Next step" name="nextStepText" optional error={e.nextStepText} />
        <TextField label="Next step due" name="nextStepDue" type="date" optional error={e.nextStepDue} />
      </div>
      <SubmitButton pendingLabel="Saving…">Add to timeline</SubmitButton>
    </form>
  );
}

/** One small form per button so each carries its own action and result. */
function ContactAction({ orgId, contactId, action, label }: { orgId: string; contactId: string; action: string; label: string }) {
  const [state, run] = useActionState(setContactFlag.bind(null, orgId, contactId), {});
  return (
    <form action={run} className="inline">
      <input type="hidden" name="action" value={action} />
      <button type="submit" className={smallButton}>{label}</button>
      {state.error && <span role="alert" className="ml-2 text-xs font-bold text-orange-dark">{state.error}</span>}
    </form>
  );
}

export function ContactActions({ orgId, contactId, isActive, doNotContact }: { orgId: string; contactId: string; isActive: boolean; doNotContact: boolean }) {
  return (
    <span className="flex flex-wrap gap-2">
      {doNotContact ? (
        <ContactAction orgId={orgId} contactId={contactId} action="allow_contact" label="Allow contact" />
      ) : (
        <ContactAction orgId={orgId} contactId={contactId} action="do_not_contact" label="Do not contact" />
      )}
      {isActive ? (
        <ContactAction orgId={orgId} contactId={contactId} action="deactivate" label="Mark inactive" />
      ) : (
        <ContactAction orgId={orgId} contactId={contactId} action="reactivate" label="Reactivate" />
      )}
    </span>
  );
}
