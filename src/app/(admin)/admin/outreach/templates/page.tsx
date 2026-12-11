import type { Metadata } from "next";
import Link from "next/link";
import { getSignature, getTemplates } from "@/utils/hub/templates";
import { SignatureForm } from "@/components/admin/outreach-templates";

export const metadata: Metadata = { title: "Templates | Launchpad Admin" };
export const dynamic = "force-dynamic";

/** Templates and the signature. Templates are switched off, never deleted, so the message log keeps its references. */
export default async function TemplatesPage() {
  const [{ rows, error }, signature] = await Promise.all([getTemplates(), getSignature()]);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Templates</h1>
          <p className="text-xs">The emails Mail merge can queue. Any edit means a fresh test before a real batch.</p>
        </div>
        <Link href="/admin/outreach/templates/new" className="rounded-md bg-teal-dark px-3 py-2 text-xs font-bold text-white">New template</Link>
      </div>
      {error && <div role="alert" className="mb-6 rounded-md border-l-4 border-orange-dark bg-orange-tint3 px-3 py-3">Templates couldn&apos;t be loaded. Migration 0020 may not be applied yet.</div>}
      <div className="mb-8 overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
        <table className="w-full text-left text-base">
          <thead className="bg-grey-tint3 text-xs uppercase tracking-wide">
            <tr><th className="px-3 py-2">Template</th><th className="px-3 py-2">Audience</th><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Version</th><th className="px-3 py-2">Active</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td className="px-3 py-3" colSpan={5}>No templates yet.</td></tr>
            ) : rows.map((t) => (
              <tr key={t.key} className="border-t border-grey-tint2 align-top">
                <td className="px-3 py-2"><Link className="font-bold text-teal-dark underline" href={`/admin/outreach/templates/${t.key}`}>{t.name}</Link><span className="block text-xs">{t.key}</span></td>
                <td className="px-3 py-2">{t.audience}</td>
                <td className="px-3 py-2">{t.subject}</td>
                <td className="px-3 py-2">{t.version}</td>
                <td className="px-3 py-2">{t.is_active ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section className="max-w-2xl rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">Signature</h2>
        <SignatureForm text={signature?.text ?? ""} html={signature?.html ?? ""} />
      </section>
    </>
  );
}
