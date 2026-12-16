import type { Metadata } from "next";
import Link from "next/link";
import { getSchedule, getSlot } from "@/utils/hub/schedule";
import { formatTime, parseTime } from "@/utils/hub/slot-rules";
import { phillyToday, slotDay } from "@/utils/hub/format";
import { CancelSlotButton, SlotForm, type SlotFormValues } from "@/components/admin/outreach-schedule";

export const metadata: Metadata = { title: "Schedule | Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const BLANK: SlotFormValues = {
  id: null, kind: "info session", status: "open", slot_date: "", starts_at: "", ends_at: "", org_id: "", label: "", staff: "",
  arrive_early_min: "", travel_to_min: "", travel_from_min: "", notes: "",
};

/**
 * Schedule: the visit slots that exist (offered, hold, booked, blocked, or added on purpose), six weeks from the chosen day,
 * with clashes once arrive-early and travel minutes are counted. Replaces the Slot Inventory sheet. Clashes warn, never block.
 * The Outreach Google calendar is still where people see events; this page does not write to it.
 */
export default async function SchedulePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined)) ?? "";
  const from = /^\d{4}-\d{2}-\d{2}$/.test(one("from")) ? one("from") : phillyToday();
  const editId = one("edit");
  const [{ slots, clashes, orgs, error }, editing] = await Promise.all([getSchedule(from), editId ? getSlot(editId) : Promise.resolve(null)]);

  const clashBySlot = new Map<string, string[]>();
  const byId = new Map(slots.map((s) => [s.id, s]));
  for (const c of clashes) {
    const a = byId.get(c.slot_a);
    const b = byId.get(c.slot_b);
    const name = (s: typeof a) => (s ? s.orgs?.name ?? s.label ?? s.kind : "another slot");
    const msg = (other: typeof a) => `${c.person} is double-booked with ${name(other)} from ${formatTime(c.overlap_from)} to ${formatTime(c.overlap_to)}`;
    clashBySlot.set(c.slot_a, [...(clashBySlot.get(c.slot_a) ?? []), msg(b)]);
    clashBySlot.set(c.slot_b, [...(clashBySlot.get(c.slot_b) ?? []), msg(a)]);
  }
  const days = [...new Set(slots.map((s) => s.slot_date))];
  const values: SlotFormValues = editing
    ? {
        id: editing.id, kind: editing.kind, status: editing.status, slot_date: editing.slot_date,
        starts_at: editing.starts_at.slice(0, 5), ends_at: editing.ends_at.slice(0, 5), org_id: editing.org_id ?? "",
        label: editing.label ?? "", staff: editing.staff.join(", "), arrive_early_min: editing.arrive_early_min?.toString() ?? "",
        travel_to_min: editing.travel_to_min?.toString() ?? "", travel_from_min: editing.travel_from_min?.toString() ?? "", notes: editing.notes ?? "",
      }
    : BLANK;
  const statusTag: Record<string, string> = {
    booked: "bg-green-tint3 text-green-dark", hold: "bg-orange-tint3 text-orange-dark", offered: "bg-teal-tint3 text-teal-dark",
    open: "bg-white text-grey border border-grey-tint1", blocked: "bg-grey-tint3 text-grey",
  };

  return (
    <>
      <h1 className="text-2xl font-bold">Schedule</h1>
      <p className="mb-4 text-xs">
        Visits and windows from {slotDay(from)}, six weeks out. Times are Philly time. {clashes.length ? `${clashes.length} clash${clashes.length === 1 ? "" : "es"} once travel is counted.` : "No clashes once travel is counted."}
      </p>
      <form action="/admin/outreach/schedule" className="mb-6 flex flex-wrap items-end gap-2">
        <label className="block text-xs font-bold" htmlFor="from">Start from
          <input id="from" name="from" type="date" defaultValue={from} className="mt-1 block rounded-md border border-grey-tint1 bg-white px-3 py-2 text-base" />
        </label>
        <button type="submit" className="rounded-md bg-teal-dark px-4 py-2 text-base font-bold text-white">Show</button>
      </form>
      {error && (
        <div role="alert" className="mb-6 rounded-md border-l-4 border-orange-dark bg-orange-tint3 px-3 py-3">
          The schedule couldn&apos;t be loaded. If this is a new setup, migration 529003 (visit slots) may not be applied yet.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <section>
          {days.length === 0 ? (
            <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No slots in these six weeks.</p></div>
          ) : (
            days.map((d) => (
              <div key={d} className="mb-4 rounded-lg border border-grey-tint2 bg-white p-4 shadow-sm">
                <h2 className="mb-2 text-lg font-bold">{slotDay(d)}</h2>
                <ul>
                  {slots.filter((s) => s.slot_date === d).map((s) => {
                    const name = s.orgs?.name ?? s.label ?? "Unnamed";
                    const issues = clashBySlot.get(s.id) ?? [];
                    const start = parseTime(s.starts_at) ?? 0;
                    const arriveBy = s.arrive_early_min || s.travel_to_min ? start - (s.arrive_early_min ?? 0) : null;
                    return (
                      <li key={s.id} className={`mb-2 rounded-md border p-3 ${issues.length ? "border-orange-dark" : "border-grey-tint2"}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <b>{formatTime(s.starts_at)} to {formatTime(s.ends_at)}</b> · {name}{" "}
                            <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${statusTag[s.status] ?? ""}`}>{s.status}</span>
                            <span className="ml-1 text-xs">{s.kind}</span>
                          </span>
                          <span className="flex gap-1">
                            <Link className="rounded-md border border-grey-tint1 bg-white px-2 py-1 text-xs font-bold text-teal-dark" href={`/admin/outreach/schedule?from=${from}&edit=${s.id}`}>Edit</Link>
                            <CancelSlotButton slotId={s.id} label={`${name} on ${slotDay(d)}`} />
                          </span>
                        </div>
                        <p className="text-xs">
                          {s.staff.length ? `Staff: ${s.staff.join(", ")}` : "No staff yet"}
                          {" · "}
                          {s.travel_to_min === null ? "travel not set" : `${s.travel_to_min} min there, ${s.travel_from_min ?? 0} min back`}
                          {arriveBy !== null && ` · arrive by ${formatTime(`${Math.floor(arriveBy / 60)}:${String(arriveBy % 60).padStart(2, "0")}`)}`}
                          {s.reserved_by && " · held by a queued offer"}
                        </p>
                        {s.needs_review && <p className="text-xs font-bold text-orange-dark">Needs review: {s.review_reason ?? "check this row"}</p>}
                        {issues.map((m) => <p key={m} className="text-xs font-bold text-orange-dark">Clash: {m}</p>)}
                        {s.notes && <p className="text-xs">{s.notes}</p>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>
        <aside className="rounded-lg border border-grey-tint2 bg-white p-4 shadow-sm">
          <h2 className="mb-3 text-lg font-bold">{editing ? "Edit slot" : "Add a slot"}</h2>
          {editing && <p className="mb-3 text-xs"><Link className="text-teal-dark underline" href={`/admin/outreach/schedule?from=${from}`}>Add a new one instead</Link></p>}
          <SlotForm key={values.id ?? "new"} values={values} orgs={orgs} />
        </aside>
      </div>
    </>
  );
}
