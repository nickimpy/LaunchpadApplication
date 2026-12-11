"use client";

import { useState, useTransition } from "react";
import { cancelBatch, markTemplateTested } from "@/app/(admin)/admin/outreach/mail-actions";

const small = "rounded-md border border-grey-tint1 bg-white px-3 py-1 text-xs font-bold text-teal-dark hover:bg-grey-tint4 disabled:opacity-60";

/** Cancel the queued messages in a batch. Drafts already in Gmail stay there. */
export function CancelBatchButton({ batchId }: { batchId: string }) {
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  if (!sure) return <button type="button" className={small} onClick={() => setSure(true)}>Cancel queued</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" className={small} disabled={pending}
        onClick={() => start(async () => { const r = await cancelBatch(batchId); setMsg(r.ok ? `Cancelled ${r.cancelled ?? 0}.` : r.error ?? "Couldn't cancel."); setSure(false); })}>
        Yes, cancel the queued ones
      </button>
      <button type="button" className={small} onClick={() => setSure(false)}>Keep</button>
      {msg && <span role="status" className="text-xs">{msg}</span>}
    </span>
  );
}

/** Record that Jay read the test draft of this exact wording. The server checks a test draft exists. */
export function MarkTestedButton({ templateKey }: { templateKey: string }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className={small} disabled={pending}
        onClick={() => start(async () => { const r = await markTemplateTested(templateKey); setMsg(r.ok ? "Marked tested. Real batches can use it for 14 days or until the text changes." : r.error ?? "Couldn't mark it tested."); })}>
        I read the test draft: mark tested
      </button>
      {msg && <span role="status" className="text-xs">{msg}</span>}
    </span>
  );
}
