"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { queueBatch, type QueueBatchResult } from "@/app/(admin)/admin/outreach/mail-actions";
import { MM, bodyToHtml, greeting, lint, recipients, render, skipReason, type Row } from "@/utils/hub/mail/merge";

type Item = { id: string; name: string; status: string; pipeline: string; row: Row };
export type ComposerTemplate = { key: string; name: string; audience: string; subject: string; body: string };

const FALLBACK_SIGNATURE = "Yours in service,\nJay (Jeron) Williams II (they/them)\nOutreach Coordinator, Launchpad";
const DEFAULT_SUBJECT = "LiftOff: paid tech apprenticeship for young adults 18 to 24";
const DEFAULT_BODY =
  "{{Greeting}}\n\nI hope you're doing well! I'm Jay from Launchpad here in Philadelphia. We'd love to share LiftOff with the young adults at {{Org}}. Applications are open through January 15. Apply here: https://clicksy.link/lp/sc2\n\nThank you!\n\n{{Signature}}";

type Result = {
  state: "ok" | "skip" | "bad";
  why: string;
  problems: string[];
  rec: ReturnType<typeof recipients>;
  subject: string;
  body: string;
};

function evaluate(item: Item, subject: string, body: string, includeUnverified: boolean): Result {
  const skip = skipReason(item.row, { notes: "" }, { includeUnverified });
  const rec = recipients(item.row);
  const vars = { Greeting: greeting(rec.names), Org: item.name, "Contact First": rec.names[0] ?? "", Signature: MM.SIG_MARK };
  const s = render(subject, vars);
  const b = render(body, vars);
  const problems = [...lint(s.text, b.text.split(MM.SIG_MARK).join(""))];
  const missing = [...s.missing, ...b.missing];
  if (missing.length) problems.push("unfilled token: " + [...new Set(missing)].map((m) => `{{${m}}}`).join(", "));
  if (s.placeholder || b.placeholder) problems.push("has a [PLACEHOLDER] left in the text");
  if (rec.skip) problems.push(rec.skip);
  const state = skip ? "skip" : problems.length ? "bad" : "ok";
  return { state, why: skip || problems[0] || "", problems, rec, subject: s.text, body: b.text };
}

export function MailMergePreview({ items, templates = [], signature }: { items: Item[]; templates?: ComposerTemplate[]; signature?: string | null }) {
  const [templateKey, setTemplateKey] = useState("");
  const [draftSubject, setSubject] = useState(DEFAULT_SUBJECT);
  const [draftBody, setBody] = useState(DEFAULT_BODY);
  const [includeUnverified, setIncludeUnverified] = useState(false);
  const [selected, setSelected] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<null | "test" | "real">(null);
  const [result, setResult] = useState<QueueBatchResult | null>(null);
  const [pending, startTransition] = useTransition();

  const tpl = templates.find((t) => t.key === templateKey) ?? null;
  const subject = tpl ? tpl.subject : draftSubject;
  const body = tpl ? tpl.body : draftBody;
  const sigText = signature || FALLBACK_SIGNATURE;

  const results = useMemo(() => items.map((i) => evaluate(i, subject, body, includeUnverified)), [items, subject, body, includeUnverified]);
  const count = (s: Result["state"]) => results.filter((r) => r.state === s).length;
  const current = results[Math.min(selected, results.length - 1)];
  const html = current ? bodyToHtml(current.body, sigText) : "";
  const pickedIds = items.filter((it) => picked.has(it.id)).map((it) => it.id);
  const canQueue = Boolean(tpl && tpl.audience === "partners" && pickedIds.length && signature);

  if (items.length === 0) {
    return <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No organizations yet. Run the import first.</p></div>;
  }

  const tag = (state: Result["state"]) =>
    state === "ok" ? "bg-green-tint3 text-green-dark" : state === "skip" ? "bg-grey-tint3 text-grey" : "bg-orange-tint3 text-orange-dark";
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = (testToMe: boolean) => {
    if (!tpl) return;
    setConfirming(null);
    startTransition(async () => {
      const r = await queueBatch({ templateKey: tpl.key, orgIds: pickedIds, includeUnverified, origin: "partners", testToMe });
      setResult(r);
    });
  };
  const button = "rounded-md px-3 py-2 text-base font-bold disabled:opacity-60";

  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <section>
        <div className="mb-4 rounded-lg border border-grey-tint2 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">This batch</h2>
          <p className="mb-3 flex flex-wrap gap-2 text-xs font-bold">
            <span className={`rounded-full px-3 py-1 ${tag("ok")}`}>{count("ok")} ready</span>
            <span className={`rounded-full px-3 py-1 ${tag("skip")}`}>{count("skip")} skipped</span>
            <span className={`rounded-full px-3 py-1 ${tag("bad")}`}>{count("bad")} blocked</span>
          </p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={includeUnverified} onChange={(e) => setIncludeUnverified(e.target.checked)} />
            Include rows flagged in Verify
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark"
              onClick={() => setPicked(new Set(items.filter((_, i) => results[i].state === "ok").map((it) => it.id)))}>Select all ready</button>
            <button type="button" className="rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark"
              onClick={() => setPicked(new Set())}>Clear</button>
          </div>
          <p className="mt-2 text-xs">{pickedIds.length} selected.</p>
        </div>
        <div className="max-h-[70vh] overflow-y-auto rounded-lg border border-grey-tint2 bg-white p-3 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Organizations</h2>
          {items.map((it, i) => (
            <div key={it.id} className={`mb-2 flex gap-2 rounded-lg border p-3 ${i === selected ? "border-2 border-teal-dark" : "border-grey-tint2"}`}>
              <input type="checkbox" aria-label={`Include ${it.name}`} checked={picked.has(it.id)} onChange={() => toggle(it.id)} className="mt-1" />
              <button type="button" onClick={() => setSelected(i)} aria-pressed={i === selected} className="block w-full text-left hover:bg-grey-tint4">
                <span className="block font-bold text-teal-dark">{it.name}</span>
                <span className="block text-xs">{it.status} · {it.pipeline}</span>
                <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${tag(results[i].state)}`}>
                  {results[i].state === "ok" ? "ready" : `${results[i].state === "skip" ? "skipped" : "blocked"}: ${results[i].why}`}
                </span>
              </button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-4 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Template</h2>
          <label className="mb-1 block font-bold" htmlFor="mm-template">Saved template</label>
          <select id="mm-template" value={templateKey} onChange={(e) => { setTemplateKey(e.target.value); setResult(null); }}
            className="w-full rounded-md border border-grey-tint1 bg-white px-3 py-2 text-base">
            <option value="">Scratch text (preview only, cannot be queued)</option>
            {templates.map((t) => <option key={t.key} value={t.key}>{t.name} ({t.audience})</option>)}
          </select>
          {tpl && (
            <p className="mt-2 text-xs">
              Saved text is read-only here. <Link className="text-teal-dark underline" href={`/admin/outreach/templates/${tpl.key}`}>Edit the template</Link>.
            </p>
          )}
          <label className="mb-1 mt-3 block font-bold" htmlFor="mm-subject">Subject</label>
          <input id="mm-subject" value={subject} readOnly={Boolean(tpl)} onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-md border border-grey-tint1 px-3 py-2 text-base read-only:bg-grey-tint4" />
          <label className="mb-1 mt-3 block font-bold" htmlFor="mm-body">Body</label>
          <textarea id="mm-body" value={body} readOnly={Boolean(tpl)} onChange={(e) => setBody(e.target.value)} rows={9}
            className="w-full rounded-md border border-grey-tint1 px-3 py-2 text-base read-only:bg-grey-tint4" />
          <p className="mt-2 text-xs">Tokens: {"{{Greeting}} {{Org}} {{Contact First}} {{Signature}}"}. Dollar amounts, em dashes, &ldquo;ET&rdquo; and unfilled tokens are blocked.</p>
        </div>

        <div className="mb-4 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Queue drafts</h2>
          <p className="mb-3 text-xs">
            Queueing makes Gmail drafts in outreach@ through the mailer (every 5 minutes). Nothing sends: you read each draft in Gmail and send it there.
            Test to yourself first. A real batch needs this template marked tested in its current wording.
          </p>
          {!signature && <p className="mb-2 text-xs font-bold text-orange-dark">The signature isn&apos;t set up yet. Add it on the Templates page.</p>}
          {tpl && tpl.audience !== "partners" && <p className="mb-2 text-xs font-bold text-orange-dark">Only partner templates can be queued. Student emails wait on a privacy decision.</p>}
          {confirming ? (
            <div role="alertdialog" aria-label="Confirm queue" className="rounded-md border-l-4 border-orange-dark bg-orange-tint3 p-3">
              <p className="mb-2">
                {confirming === "test"
                  ? "Queue ONE test draft addressed only to you, built for the first selected organization that passes the rules?"
                  : `Queue drafts for ${pickedIds.length} organizations with "${tpl?.name}"? Skipped and blocked ones are logged with the reason.`}
              </p>
              <div className="flex gap-2">
                <button type="button" className={`${button} bg-teal-dark text-white`} onClick={() => run(confirming === "test")}>Yes, queue</button>
                <button type="button" className={`${button} border border-grey-tint1 bg-white text-teal-dark`} onClick={() => setConfirming(null)}>Go back</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!canQueue || pending} className={`${button} border border-teal-dark bg-white text-teal-dark`} onClick={() => setConfirming("test")}>
                Test to me first
              </button>
              <button type="button" disabled={!canQueue || pending} className={`${button} bg-teal-dark text-white`} onClick={() => setConfirming("real")}>
                Queue {pickedIds.length} drafts
              </button>
            </div>
          )}
          {pending && <p className="mt-2 text-xs" role="status">Queueing…</p>}
          {result && !result.ok && <p className="mt-3 font-bold text-orange-dark" role="alert">{result.error}</p>}
          {result && result.ok && (
            <div className="mt-3" role="status">
              <p className="font-bold text-green-dark">
                Queued {result.counts.queued}, skipped {result.counts.skipped}, blocked {result.counts.blocked}.{" "}
                <Link className="text-teal-dark underline" href={`/admin/outreach/queue?batch=${result.batchId}`}>Watch it in the queue</Link>.
              </p>
              {result.held.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs">{result.held.map((h) => <li key={h.org}>{h.org}: {h.reason}</li>)}</ul>
              )}
            </div>
          )}
        </div>

        {current && (
          <>
            <div className="mb-4 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
              <h2 className="mb-2 text-lg font-bold">Who it goes to</h2>
              <dl className="grid grid-cols-[80px_1fr] gap-x-3 gap-y-1">
                <dt className="font-bold">To</dt><dd>{current.rec.to || "nobody"}</dd>
                <dt className="font-bold">CC</dt><dd>{current.rec.cc.length ? current.rec.cc.join(", ") : "none"}</dd>
                <dt className="font-bold">BCC</dt><dd>{current.rec.bcc.join(", ")}</dd>
                <dt className="font-bold">Greeting</dt><dd>{greeting(current.rec.names)}</dd>
              </dl>
              {current.rec.warnings.map((w) => (
                <span key={w} className="mr-2 mt-2 inline-block rounded-full bg-orange-tint3 px-2 py-0.5 text-xs font-bold text-orange-dark">{w}</span>
              ))}
            </div>

            <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
              <h2 className="mb-2 text-lg font-bold">Preview</h2>
              {current.state === "skip" && <p className="mb-2 font-bold">Skipped: {current.why}</p>}
              {current.problems.length > 0 && (
                <ul className="mb-3 list-disc pl-5 font-bold text-orange-dark">{current.problems.map((p) => <li key={p}>{p}</li>)}</ul>
              )}
              {current.state === "ok" && <p className="mb-3 text-xs font-bold text-green-dark">Passes every check. It could be drafted.</p>}
              <div className="rounded-md border border-grey-tint2 p-4 text-base">
                <p className="mb-3 font-bold">{current.subject}</p>
                {/* The HTML is built from escaped text by bodyToHtml, the same function the sender will use. */}
                <div dangerouslySetInnerHTML={{ __html: html }} />
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
