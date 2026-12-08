import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgDetail } from "@/utils/hub/partners";
import { formatDate } from "@/utils/dates";
import { ContactActions, LogEntryForm, OrgProgramForm, OrgStatusForm } from "@/components/admin/outreach-forms";

export const metadata: Metadata = { title: "Partner — Launchpad Admin" };
export const dynamic = "force-dynamic";

export default async function PartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await getOrgDetail(id);
  if (!d) notFound();
  const { org, contacts, log } = d;
  const text = (k: string) => (org[k] as string | null | undefined) ?? "";

  return (
    <>
      <p className="mb-3 text-xs">
        <Link className="text-teal-dark underline" href="/admin/outreach">← Partners</Link>
      </p>
      <h1 className="mb-1 text-2xl font-bold">{org.name}</h1>
      <p className="mb-6 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full bg-teal-tint3 px-3 py-1 font-bold text-teal-dark">{org.status}</span>
        <span className="rounded-full bg-green-tint3 px-3 py-1 font-bold text-green-dark">{org.pipeline}</span>
        <span className="rounded-full bg-grey-tint3 px-3 py-1 font-bold">{org.network}</span>
        {Boolean(org.needs_review) && <span className="rounded-full bg-orange-tint3 px-3 py-1 font-bold text-orange-dark">Needs review</span>}
      </p>

      {Boolean(org.needs_review) && text("review_reason") && (
        <div className="mb-6 rounded-lg border border-orange-tint2 bg-orange-tint3 p-4 text-orange-dark">
          <p className="font-bold">Why this was flagged</p>
          <p>{text("review_reason")}</p>
        </div>
      )}

      <div className="mb-6 grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold">Status</h2>
          <OrgStatusForm orgId={org.id} status={org.status} reason={text("status_reason")} />
        </section>
        <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold">Program</h2>
          <OrgProgramForm orgId={org.id} pipeline={org.pipeline} stage={text("liftoff_stage")} />
        </section>
      </div>

      <div className="mb-6 grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold">Notes</h2>
          <p className="whitespace-pre-wrap">{text("notes") || "No notes."}</p>
          {text("legacy_status") && <p className="mt-3 text-xs">The old sheet called this: {text("legacy_status")}.</p>}
        </section>
        <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold">From the old sheet, as typed</h2>
          <dl className="space-y-2">
            <div><dt className="text-xs font-bold">Next step</dt><dd className="whitespace-pre-wrap">{text("legacy_next_step") || "None."}</dd></div>
            <div><dt className="text-xs font-bold">Verify</dt><dd className="whitespace-pre-wrap">{text("legacy_verify") || "None."}</dd></div>
            <div><dt className="text-xs font-bold">More contacts</dt><dd className="whitespace-pre-wrap">{text("legacy_more_contacts") || "None."}</dd></div>
          </dl>
          <p className="mt-3 text-xs">Kept exactly as imported so nothing is guessed. A person turns these into real contacts and log entries.</p>
        </section>
      </div>

      <section className="mb-6 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Contacts ({contacts.filter((c) => c.is_active).length})</h2>
        {contacts.length === 0 ? (
          <p>No contacts on file.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-base">
              <thead className="text-xs uppercase tracking-wide">
                <tr><th className="py-2 pr-3">Name</th><th className="py-2 pr-3">Role</th><th className="py-2 pr-3">Email</th><th className="py-2 pr-3">Notes</th><th className="py-2">Actions</th></tr>
              </thead>
              <tbody>
                {contacts.map((c) => (
                  <tr key={c.id} className={`border-t border-grey-tint2 align-top ${c.is_active ? "" : "opacity-60"}`}>
                    <td className="py-2 pr-3">
                      {c.name || "No name"}
                      {c.is_champion && <span className="ml-2 rounded-full bg-green-tint3 px-2 py-0.5 text-xs font-bold text-green-dark">Champion</span>}
                    </td>
                    <td className="py-2 pr-3">{c.role ?? ""}</td>
                    <td className="py-2 pr-3">{c.email ?? <span className="text-orange-dark">No email</span>}</td>
                    <td className="py-2 text-xs">
                      {!c.is_active && <span className="mr-2 font-bold">Inactive.</span>}
                      {c.do_not_contact && <span className="mr-2 font-bold text-orange-dark">Do not contact.</span>}
                      {c.bounced_at && <span className="mr-2 font-bold text-orange-dark">Bounced {formatDate(c.bounced_at)}.</span>}
                      {c.verify_flag}
                    </td>
                    <td className="py-2">
                      <ContactActions orgId={org.id} contactId={c.id} isActive={c.is_active} doNotContact={c.do_not_contact} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Timeline</h2>
        <div className="mb-6 rounded-md border border-grey-tint2 bg-grey-tint4 p-4">
          <h3 className="mb-3 font-bold">Add an entry</h3>
          <LogEntryForm orgId={org.id} />
        </div>
        {log.length === 0 ? (
          <p>Nothing logged yet.</p>
        ) : (
          <ul className="space-y-3">
            {log.map((e) => (
              <li key={e.id} className="border-t border-grey-tint2 pt-3 first:border-t-0 first:pt-0">
                <p className="text-xs font-bold">
                  {formatDate(e.occurred_at)} · {e.channel} · {e.direction === "out" ? "from us" : e.direction === "in" ? "from them" : "internal"}
                  {e.imported ? " · imported" : ""}
                </p>
                {e.summary && <p>{e.summary}</p>}
                {e.next_step_text && <p className="text-xs">Next step: {e.next_step_text}{e.next_step_due ? ` (due ${formatDate(e.next_step_due)})` : ""}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
