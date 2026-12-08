/**
 * Outreach Hub: the contract between the portal and the Apps Script mailer (hub plan 7.1, option B).
 * The portal never talks to Gmail. The script, running as outreach@, claims queued messages, makes Gmail DRAFTS, and reports back.
 * Pure functions only (token check, request shapes), so they are testable without Next, Supabase, or Google.
 * Server only: uses node:crypto.
 */
import { timingSafeEqual } from 'node:crypto';

/** A bridge token must be long enough to be a real secret. Anything shorter is treated as "not configured". */
export const MIN_TOKEN_LENGTH = 32;

/** True only when a token is configured, long enough, and the Authorization header is exactly `Bearer <token>`. Constant time. */
export function bridgeAuthorized(header: string | null | undefined, token: string | undefined): boolean {
  if (!token || token.length < MIN_TOKEN_LENGTH) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const got = Buffer.from(header ?? '');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export type OutboxMessage = {
  id: string;
  to: string;
  cc: string[];
  bcc: string[];
  subject: string;
  plain: string;
  html: string;
  plainOnly: boolean;
  attachments: string[];
};

type MessageRow = {
  id: string; to_addr: string | null; cc_addrs: string[] | null; bcc_addrs: string[] | null; subject: string | null;
  body_plain: string | null; body_html: string | null; plain_only: boolean | null; attachments: string[] | null;
};

/** What the script gets: only what it needs to make one draft. No org names, no contact ids, no notes. */
export function toOutbox(rows: MessageRow[]): OutboxMessage[] {
  return rows
    .filter((r) => r.to_addr && r.subject && r.body_plain)
    .map((r) => ({
      id: r.id,
      to: r.to_addr as string,
      cc: r.cc_addrs ?? [],
      bcc: r.bcc_addrs ?? [],
      subject: r.subject as string,
      plain: r.body_plain as string,
      html: r.body_html ?? '',
      plainOnly: Boolean(r.plain_only),
      attachments: r.attachments ?? [],
    }));
}

export type DraftResult = { id: string; ok: boolean; draftId: string | null; threadId: string | null; error: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_RESULTS = 100;

/** Validate what the script posts back. Returns the clean results, or the first problem. Never trusts a field's type. */
export function parseResults(body: unknown): { ok: true; results: DraftResult[] } | { ok: false; error: string } {
  const list = (body as { results?: unknown } | null)?.results;
  if (!Array.isArray(list)) return { ok: false, error: 'results must be a list' };
  if (list.length > MAX_RESULTS) return { ok: false, error: `at most ${MAX_RESULTS} results per call` };
  const results: DraftResult[] = [];
  for (const r of list as Array<Record<string, unknown>>) {
    if (!r || typeof r.id !== 'string' || !UUID.test(r.id)) return { ok: false, error: 'each result needs a message id' };
    const ok = r.ok === true;
    const str = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : null);
    const draftId = str(r.draftId, 200);
    const threadId = str(r.threadId, 200);
    if (ok && (!draftId || !threadId)) return { ok: false, error: `result ${r.id} says ok but has no draftId and threadId` };
    results.push({ id: r.id, ok, draftId, threadId, error: ok ? null : str(r.error, 500) ?? 'The mailer reported a failure.' });
  }
  return { ok: true, results };
}
