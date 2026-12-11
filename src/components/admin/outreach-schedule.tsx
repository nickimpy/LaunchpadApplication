"use client";

import { useActionState, useState, useTransition } from "react";
import { cancelSlot, saveSlot } from "@/app/(admin)/admin/outreach/schedule/actions";
import type { HubFormState } from "@/utils/hub/form-state";
import { SLOT_KINDS, SLOT_STATUSES } from "@/utils/hub/slot-rules";
import { Alert, SelectField, SubmitButton, TextField, Textarea } from "@/components/forms";

export type SlotFormValues = {
  id: string | null; kind: string; status: string; slot_date: string; starts_at: string; ends_at: string; org_id: string;
  label: string; staff: string; arrive_early_min: string; travel_to_min: string; travel_from_min: string; notes: string;
};

/** Add or edit one visit slot. Travel minutes feed the clash check; unknown travel counts as zero and shows "not set". */
export function SlotForm({ values, orgs }: { values: SlotFormValues; orgs: { id: string; name: string }[] }) {
  const [state, action] = useActionState(saveSlot.bind(null, values.id), {} as HubFormState);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      <div className="grid gap-x-4 sm:grid-cols-3">
        <TextField label="Date" name="slot_date" type="date" defaultValue={values.slot_date} error={e.slot_date} />
        <TextField label="Start" name="starts_at" type="time" defaultValue={values.starts_at} error={e.starts_at} />
        <TextField label="End" name="ends_at" type="time" defaultValue={values.ends_at} error={e.ends_at} />
      </div>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <SelectField label="Kind" name="kind" defaultValue={values.kind} options={SLOT_KINDS} error={e.kind} />
        <SelectField label="Status" name="status" defaultValue={values.status} options={SLOT_STATUSES.filter((s) => s !== "cancelled")} error={e.status} />
      </div>
      <SelectField label="School or partner" name="org_id" optional defaultValue={values.org_id}
        options={[{ value: "", label: "None" }, ...orgs.map((o) => ({ value: o.id, label: o.name }))]} error={e.org_id} />
      <TextField label="Name as people say it" name="label" optional defaultValue={values.label} hint="Needed for offered, hold and booked when no organization is picked." error={e.label} />
      <TextField label="Staff going" name="staff" optional defaultValue={values.staff} hint="First names, separated by commas." error={e.staff} />
      <div className="grid gap-x-4 sm:grid-cols-3">
        <TextField label="Arrive early (min)" name="arrive_early_min" inputMode="numeric" optional defaultValue={values.arrive_early_min} error={e.arrive_early_min} />
        <TextField label="Travel there (min)" name="travel_to_min" inputMode="numeric" optional defaultValue={values.travel_to_min} error={e.travel_to_min} />
        <TextField label="Travel back (min)" name="travel_from_min" inputMode="numeric" optional defaultValue={values.travel_from_min} error={e.travel_from_min} />
      </div>
      <Textarea label="Notes" name="notes" optional rows={2} defaultValue={values.notes} error={e.notes} />
      <SubmitButton pendingLabel="Saving…">{values.id ? "Save slot" : "Add slot"}</SubmitButton>
    </form>
  );
}

export function CancelSlotButton({ slotId, label }: { slotId: string; label: string }) {
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const small = "rounded-md border border-grey-tint1 bg-white px-2 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4 disabled:opacity-60";
  if (!sure) return <button type="button" className={small} onClick={() => setSure(true)} aria-label={`Cancel ${label}`}>Cancel</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" disabled={pending} className={small}
        onClick={() => start(async () => { const r = await cancelSlot(slotId); if (!r.ok) setError(r.error ?? "Couldn't cancel."); setSure(false); })}>
        Yes, cancel it
      </button>
      <button type="button" className={small} onClick={() => setSure(false)}>Keep</button>
      {error && <span role="alert" className="text-xs text-orange-dark">{error}</span>}
    </span>
  );
}
