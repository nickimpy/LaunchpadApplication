"use client";

import { useMemo, useState } from "react";
import { MM, bodyToHtml, greeting, lint, recipients, render, skipReason, type Row } from "@/utils/hub/mail/merge";

type Item = { id: string; name: string; status: string; pipeline: string; row: Row };

const SIGNATURE = "Yours in service,\nJay (Jeron) Williams II (they/them)\nOutreach Coordinator, Launchpad";
const DEFAULT_SUBJECT = "LiftOff: paid tech apprenticeship for young adults 18 to 24";
const DEFAULT_BODY =
  "{{Greeting}}\n\nI hope you're doing well! I'm Jay from Launchpad here in Philadelphia. We'd love to share LiftOff with the young adults at {{Org}}. Applications are open through January 15. Apply here: clicksy.link/lp/sc2\n\nThank you!\n\n{{Signature}}";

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

export function MailMergePreview({ items }: { items: Item[] }) {
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [body, setBody] = useState(DEFAULT_BODY);
  const [includeUnverified, setIncludeUnverified] = useState(false);
  const [selected, setSelected] = useState(0);

  const results = useMemo(() => items.map((i) => evaluate(i, subject, body, includeUnverified)), [items, subject, body, includeUnverified]);
  const count = (s: Result["state"]) => results.filter((r) => r.state === s).length;
  const current = results[Math.min(selected, results.length - 1)];
  const html = current ? bodyToHtml(current.body, SIGNATURE) : "";

  if (items.length === 0) {
    return <div className="rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm"><p>No organizations yet. Run the import first.</p></div>;
  }

  const tag = (state: Result["state"]) =>
    state === "ok" ? "bg-green-tint3 text-green-dark" : state === "skip" ? "bg-grey-tint3 text-grey" : "bg-orange-tint3 text-orange-dark";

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
        </div>
        <div className="max-h-[70vh] overflow-y-auto rounded-lg border border-grey-tint2 bg-white p-3 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Organizations</h2>
          {items.map((it, i) => (
            <button key={it.id} type="button" onClick={() => setSelected(i)} aria-pressed={i === selected}
              className={`mb-2 block w-full rounded-lg border p-3 text-left hover:bg-grey-tint4 ${i === selected ? "border-2 border-teal-dark" : "border-grey-tint2"}`}>
              <span className="block font-bold text-teal-dark">{it.name}</span>
              <span className="block text-xs">{it.status} · {it.pipeline}</span>
              <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${tag(results[i].state)}`}>
                {results[i].state === "ok" ? "ready" : `${results[i].state === "skip" ? "skipped" : "blocked"}: ${results[i].why}`}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-4 rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
          <h2 className="mb-2 text-lg font-bold">Template</h2>
          <label className="mb-1 mt-2 block font-bold" htmlFor="mm-subject">Subject</label>
          <input id="mm-subject" value={subject} onChange={(e) => setSubject(e.target.value)}
            className="w-full rounded-md border border-grey-tint1 px-3 py-2 text-base" />
          <label className="mb-1 mt-3 block font-bold" htmlFor="mm-body">Body</label>
          <textarea id="mm-body" value={body} onChange={(e) => setBody(e.target.value)} rows={9}
            className="w-full rounded-md border border-grey-tint1 px-3 py-2 text-base" />
          <p className="mt-2 text-xs">Tokens: {"{{Greeting}} {{Org}} {{Contact First}} {{Signature}}"}. Dollar amounts, em dashes, &ldquo;ET&rdquo; and unfilled tokens are blocked.</p>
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
