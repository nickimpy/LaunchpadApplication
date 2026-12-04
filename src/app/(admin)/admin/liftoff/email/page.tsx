import type { Metadata } from "next";
import Link from "next/link";
import { getLiftoffRecipients, getLiftoffTemplates } from "@/utils/liftoff/data";
import { LIFTOFF_EMAIL_BATCH_MAX } from "@/utils/liftoff/email";
import { LIFTOFF_STATUS_LABELS } from "@/utils/liftoff/options";
import { emailDryRun } from "@/utils/notify/providers";
import { Alert } from "@/components/forms";
import { LiftoffComposeForm } from "@/components/admin/liftoff-email-forms";

export const metadata: Metadata = { title: "Email LiftOff applicants — Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// One compose screen for both cases: ?id=X from a profile, or ?id=A&id=B…
// from the boxes ticked on the list.
export default async function LiftoffEmailPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const ids = [sp.id ?? []].flat().slice(0, LIFTOFF_EMAIL_BATCH_MAX + 1);
  const [picked, { templates, ready }] = await Promise.all([getLiftoffRecipients(ids), getLiftoffTemplates()]);
  const recipients = picked.filter((r) => r.email && !r.archived);
  const left = picked.filter((r) => !r.email || r.archived);
  const backHref = picked.length === 1 ? `/admin/liftoff/${picked[0].id}` : "/admin/liftoff";

  return (
    <>
      <p className="mb-3">
        <Link className="text-xs font-bold text-teal-dark underline" href={backHref}>
          ← {picked.length === 1 ? picked[0].name : "All LiftOff applications"}
        </Link>
      </p>
      <h1 className="mb-6 text-2xl font-bold">Email LiftOff applicants</h1>

      {!ready && (
        <Alert tone="error">
          Email isn’t set up in the database yet — the LiftOff emails migration needs to be run first.
        </Alert>
      )}
      {emailDryRun() && (
        <Alert tone="info">
          Email sending isn’t switched on in this environment, so nothing will actually be sent — messages are only
          recorded.
        </Alert>
      )}
      {ids.length > LIFTOFF_EMAIL_BATCH_MAX && (
        <Alert tone="error">Pick {LIFTOFF_EMAIL_BATCH_MAX} people or fewer at a time.</Alert>
      )}

      {ready && ids.length <= LIFTOFF_EMAIL_BATCH_MAX && recipients.length === 0 ? (
        <Alert tone="info">
          No one to email. Tick applicants on the{" "}
          <Link className="underline" href="/admin/liftoff">
            LiftOff list
          </Link>{" "}
          and choose “Email selected”, or use “Send an email” on a profile.
        </Alert>
      ) : (
        ready &&
        ids.length <= LIFTOFF_EMAIL_BATCH_MAX && (
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm lg:col-span-2">
              <p className="mb-6 text-xs">
                Sent from the portal’s address; replies go to the admissions inbox. Each person gets their own copy
                (no one sees the other recipients).
              </p>
              <LiftoffComposeForm
                recipients={recipients.map((r) => ({
                  id: r.id,
                  name: r.name,
                  first_name: r.first_name,
                  last_name: r.last_name,
                  preferred_name: r.preferred_name,
                  email: r.email,
                }))}
                templates={templates
                  .filter((t) => !t.archived_at)
                  .map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))}
                backHref={backHref}
              />
            </section>
            <aside className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
              <h2 className="mb-3 text-lg font-bold">
                To ({recipients.length} {recipients.length === 1 ? "person" : "people"})
              </h2>
              <ul className="space-y-1 text-xs">
                {recipients.map((r) => (
                  <li key={r.id}>
                    <strong>{r.name}</strong> · {r.email} · {LIFTOFF_STATUS_LABELS[r.status]}
                  </li>
                ))}
              </ul>
              {left.length > 0 && (
                <>
                  <h3 className="mb-1 mt-6 font-bold">Won’t be emailed</h3>
                  <ul className="space-y-1 text-xs">
                    {left.map((r) => (
                      <li key={r.id}>
                        {r.name} — {r.archived ? "archived" : "no email address"}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </aside>
          </div>
        )
      )}
    </>
  );
}
