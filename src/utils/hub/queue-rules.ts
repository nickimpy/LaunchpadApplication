// Outreach Hub: what a batch's state means to Jay, from the message_batch_summary view. Pure, so the Queue page and the
// tests agree. Run: node --test src/utils/hub/test/queue-rules.test.ts
//
// Drafts only: the mailer (Apps Script Bridge.js) claims queued messages and makes Gmail drafts. Nothing here sends.

export type BatchSummary = {
  batch_id: string; template_key: string; kind: string; batch_status: string; created_at: string;
  total: number; queued: number; claimed: number; drafted: number; sent: number; failed: number; held_back: number;
};

export type BatchState = { label: string; tone: "wait" | "ok" | "warn" | "off"; canCancel: boolean; detail: string };

/** A claim older than this with no result means the mailer probably stopped. claim_outbox turns stale claims into failed. */
export const STALE_CLAIM_MIN = 15;

export function batchState(b: BatchSummary, now: Date = new Date()): BatchState {
  const n = (x: number | string) => Number(x) || 0;
  const [queued, claimed, drafted, sent, failed, held] = [b.queued, b.claimed, b.drafted, b.sent, b.failed, b.held_back].map(n);
  const ageMin = (now.getTime() - new Date(b.created_at).getTime()) / 60000;
  if (b.batch_status === "cancelled") {
    return { label: "Cancelled", tone: "off", canCancel: false, detail: drafted ? `${drafted} drafts were already made before it was cancelled. They are still in Gmail.` : "Nothing was drafted." };
  }
  if (failed) {
    return { label: `${failed} failed`, tone: "warn", canCancel: queued > 0, detail: "Open the batch to see the error on each message. Nothing was sent." };
  }
  if (queued && !claimed && !drafted && ageMin > STALE_CLAIM_MIN) {
    return { label: "Waiting for the mailer", tone: "warn", canCancel: true, detail: `Queued ${Math.round(ageMin)} minutes ago and not picked up. Check the Bridge.js trigger (every 5 minutes).` };
  }
  if (queued || claimed) {
    return { label: claimed ? "Drafting" : "Queued", tone: "wait", canCancel: queued > 0, detail: `${queued + claimed} waiting, ${drafted} drafted so far.` };
  }
  if (drafted) {
    return { label: "Drafts ready in Gmail", tone: "ok", canCancel: false, detail: `${drafted} drafts in outreach@ under the Outreach/Merge label. Read each one and send it from Gmail.${sent ? ` ${sent} sent.` : ""}` };
  }
  if (sent) return { label: "Sent", tone: "ok", canCancel: false, detail: `${sent} sent.` };
  return { label: "Nothing to draft", tone: "off", canCancel: false, detail: held ? `All ${held} were skipped or blocked. Open the batch to see why.` : "Empty batch." };
}
