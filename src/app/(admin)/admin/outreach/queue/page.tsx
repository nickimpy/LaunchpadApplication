import type { Metadata } from "next";
import Link from "next/link";
import { getBatchMessages, getBatches } from "@/utils/hub/queue";
import { batchState } from "@/utils/hub/queue-rules";
import { phillyDateTime } from "@/utils/hub/format";
import { CancelBatchButton } from "@/components/admin/outreach-queue";

export const metadata: Metadata = { title: "Send queue | Launchpad Admin" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Send queue: every Mail merge batch and where its messages are. queued (waiting for the mailer), claimed (the mailer has
 * it), drafted (a Gmail draft exists in outreach@), failed, skipped or blocked. The mailer is Bridge.js in the Partner
 * Database Apps Script, calling /api/hub/bridge/outbox and /results. Nothing here sends: Jay sends each draft from Gmail.
 */
export default async function QueuePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const open = (Array.isArray(sp.batch) ? sp.batch[0] : sp.batch) ?? "";
  const { rows, error } = await getBatches();
  const messages = open ? await getBatchMessages(open) : [];
  const tone = { wait: "bg-teal-tint3 text-teal-dark", ok: "bg-green-tint3 text-green-dark", warn: "bg-orange-tint3 text-orange-dark", off: "bg-grey-tint3 text-grey" };

  return (
    <>
      <h1 className="text-2xl font-bold">Send queue</h1>
      <p className="mb-6 text-xs">
        Batches from Mail merge and what the mailer has done with them. Drafts land in outreach@ under Outreach/Merge. Read each one in Gmail and send it there.
      </p>
      {error && <div role="alert" className="mb-6 rounded-md border-l-4 border-orange-dark bg-orange-tint3 px-3 py-3">The queue couldn&apos;t be loaded. Migration 0020 may not be applied yet.</div>}
      {rows.length === 0 ? (
        <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No batches yet. Queue one from <Link className="text-teal-dark underline" href="/admin/outreach/mail-merge">Mail merge</Link>.</p></div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-grey-tint2 bg-white shadow-sm">
          <table className="w-full text-left text-base">
            <thead className="bg-grey-tint3 text-xs uppercase tracking-wide">
              <tr>
                <th className="px-3 py-2">Queued</th><th className="px-3 py-2">Template</th><th className="px-3 py-2">State</th>
                <th className="px-3 py-2">Counts</th><th className="px-3 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const st = batchState(b);
                return (
                  <tr key={b.batch_id} className={`border-t border-grey-tint2 align-top ${open === b.batch_id ? "bg-grey-tint4" : ""}`}>
                    <td className="px-3 py-2">{phillyDateTime(b.created_at)}{b.kind === "test" && <span className="ml-1 rounded-full bg-teal-tint3 px-2 py-0.5 text-xs font-bold">test</span>}</td>
                    <td className="px-3 py-2">{b.template_key}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone[st.tone]}`}>{st.label}</span>
                      <span className="block text-xs">{st.detail}</span>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {Number(b.queued)} queued, {Number(b.claimed)} with the mailer, {Number(b.drafted)} drafted, {Number(b.failed)} failed, {Number(b.held_back)} held back
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex flex-wrap gap-1">
                        <Link className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark" href={`/admin/outreach/queue?batch=${b.batch_id}`}>Open</Link>
                        {st.canCancel && <CancelBatchButton batchId={b.batch_id} />}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <div className="mt-6 rounded-lg border border-grey-tint2 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Messages in this batch</h2>
          {messages.length === 0 ? <p>None found.</p> : (
            <ul>
              {messages.map((m) => (
                <li key={m.id} className="mb-2 border-b border-grey-tint2 pb-2">
                  <b>{m.orgs?.name ?? "Unknown organization"}</b> · {m.status}
                  {m.drafted_at && <> · drafted {phillyDateTime(m.drafted_at)}</>}
                  {m.subject && <span className="block text-xs">{m.subject}</span>}
                  {m.skip_reason && <span className="block text-xs">Why: {m.skip_reason}</span>}
                  {m.error && <span className="block text-xs font-bold text-orange-dark">Error: {m.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
