import type { Metadata } from "next";
import Link from "next/link";
import { getLiftoffTemplates } from "@/utils/liftoff/data";
import { formatDate } from "@/utils/dates";
import { Alert } from "@/components/forms";
import { LiftoffTemplateArchiveButton, LiftoffTemplateForm } from "@/components/admin/liftoff-email-forms";

export const metadata: Metadata = { title: "LiftOff email templates — Launchpad Admin" };
export const dynamic = "force-dynamic";

export default async function LiftoffTemplatesPage() {
  const { templates, ready } = await getLiftoffTemplates();
  const active = templates.filter((t) => !t.archived_at);
  const archived = templates.filter((t) => t.archived_at);

  return (
    <>
      <p className="mb-3">
        <Link className="text-xs font-bold text-teal-dark underline" href="/admin/liftoff">
          ← All LiftOff applications
        </Link>
      </p>
      <h1 className="mb-3 text-2xl font-bold">LiftOff email templates</h1>
      <p className="mb-6 text-xs">
        Starting points for emails to applicants. Staff can still edit the text before each send. Archived templates
        are hidden from the picker, not deleted.
      </p>
      {!ready && <Alert tone="error">The LiftOff emails migration hasn’t been run yet.</Alert>}

      {active.map((t) => (
        <details key={t.id} className="mb-3 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <summary className="cursor-pointer">
            <span className="text-lg font-bold">{t.name}</span>
            <span className="text-xs"> — “{t.subject}” · edited {formatDate(t.updated_at)}</span>
          </summary>
          <div className="mt-6">
            <LiftoffTemplateForm template={t} />
            <div className="mt-3">
              <LiftoffTemplateArchiveButton id={t.id} archived={false} />
            </div>
          </div>
        </details>
      ))}

      {ready && (
        <details className="mb-9 mt-6 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <summary className="cursor-pointer text-lg font-bold">+ New template</summary>
          <div className="mt-6">
            <LiftoffTemplateForm />
          </div>
        </details>
      )}

      {archived.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold">Archived</h2>
          <ul className="space-y-3">
            {archived.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 rounded-md border border-grey-tint2 bg-white px-3 py-3">
                <span>
                  <strong>{t.name}</strong> <span className="text-xs">— “{t.subject}”</span>
                </span>
                <LiftoffTemplateArchiveButton id={t.id} archived />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
