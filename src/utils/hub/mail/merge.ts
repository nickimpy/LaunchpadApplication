/**
 * Outreach Hub: mail-merge rules, ported from launchpad/apps-script/outreach/MailMerge.js (pure functions only).
 * Drop-in for the application portal at src/utils/hub/mail/merge.ts. No Apps Script, Gmail, Supabase, or Next imports.
 * Erasable TypeScript only (no enums), so `node --test` runs it without a build.
 *
 * Changes from the script, each on purpose (hub plan sections 18 and 19):
 *   - Subject prefix check is case-insensitive ("Liftoff:" is fine). The script rejected it (known bug 6).
 *   - Template hash covers subject, body, attachments, notes, and signature, not only part of them (plan 19.1).
 *   - Config is a typed object so settings can override it from outreach_settings.
 *
 * Browser-safe: no Node imports. The template hash (needs node:crypto) lives in hash.ts.
 *
 * Not ported yet (needs the hub tables first): windows from Slot Inventory, queue and send pacing state, reply and
 * bounce sync against Gmail, Merge Log. See README.md.
 */


export type Row = Record<string, unknown>;

export type MergeConfig = {
  BCC: string[];
  ALWAYS_CC: string[];
  CC_ALL_CONTACTS: boolean;
  MAX_CC: number;
  MAX_NAMED_IN_GREETING: number;
  SKIP_STATUS_RE: RegExp;
  SKIP_NEXT_STEP_RE: RegExp;
  OFF_ROLE_RE: RegExp;
  APPROVAL_DAYS: number;
  TEAM_DOMAIN: string;
  EMAIL_RE: RegExp;
  SIG_MARK: string;
  SUBJECT_PREFIX_RE: RegExp;
  BLOCK: Array<[RegExp, string]>;
};

export const MM: MergeConfig = {
  BCC: ['nick@launchpadphilly.org', 'jay@launchpadphilly.org'],
  ALWAYS_CC: [],
  CC_ALL_CONTACTS: true,
  MAX_CC: 30,
  MAX_NAMED_IN_GREETING: 3,
  SKIP_STATUS_RE: /not a good fit|no contact|declined|on hold|not responsive/i,
  SKIP_NEXT_STEP_RE: /\b(await|awaiting|wait for|waiting on|waiting for)\b/i,
  OFF_ROLE_RE: /on leave|sabbatical|no longer|left the|retired|former|do not contact/i,
  APPROVAL_DAYS: 14,
  TEAM_DOMAIN: '@launchpadphilly.org',
  EMAIL_RE: /[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g,
  SIG_MARK: '\u0001SIG\u0001',
  SUBJECT_PREFIX_RE: /^(Launchpad|LiftOff):/i,
  BLOCK: [
    [/\$\s?\d/, 'a dollar amount'],
    [/—/, 'an em dash'],
    [/college credit/i, '"college credit"'],
    [/hourly|per hour|\/\s?hr\b|\$\s?\d+\s?\/\s?h/i, 'an hourly rate'],
    [/\b(EST|EDT|ET)\b/, 'Eastern-time wording (use Philly time)'],
    [/eastern time/i, 'Eastern-time wording (use Philly time)'],
  ],
};

/* ---------------- contacts and recipients ---------------- */

export function emails(text: unknown, cfg: MergeConfig = MM): string[] {
  const found = String(text ?? '').match(new RegExp(cfg.EMAIL_RE.source, 'g')) ?? [];
  const seen = new Set<string>();
  return found.map((e) => e.toLowerCase()).filter((e) => (seen.has(e) ? false : (seen.add(e), true)));
}

export function firstName(name: unknown): string {
  const t = String(name ?? '').trim().replace(/^(dr|mr|mrs|ms|mx)\.?\s+/i, '');
  return t.split(/\s+/)[0] || '';
}

export type Contact = { name: string; greeting: string; role: string; email: string; kind: string };

/** Champion first, then Contact 1..5, then emails typed into More Contacts. One entry per email. */
export function gatherContacts(row: Row, cfg: MergeConfig = MM): Contact[] {
  const out: Contact[] = [];
  const seen = new Set<string>();
  const add = (name: unknown, greeting: unknown, role: unknown, rawEmail: unknown, kind: string) => {
    for (const email of emails(rawEmail, cfg)) {
      if (seen.has(email)) continue;
      seen.add(email);
      out.push({
        name: String(name ?? '').trim(),
        greeting: String(greeting ?? '').trim() || firstName(name),
        role: String(role ?? '').trim(),
        email,
        kind,
      });
    }
  };
  add(row['Launchpad Champion'], row['Champion Greeting'], 'Launchpad Champion', row['Champion Email'], 'Champion');
  for (let i = 1; i <= 5; i++) {
    add(row[`Contact ${i} Name`], row[`Contact ${i} Greeting`], row[`Contact ${i} Role`], row[`Contact ${i} Email`], `Contact ${i}`);
  }
  for (const seg of String(row['More Contacts'] ?? '').split(/[;\n]+/)) {
    if (cfg.OFF_ROLE_RE.test(seg)) continue;
    add('', '', '', seg, 'More');
  }
  return out;
}

export function greeting(names: string[], cfg: MergeConfig = MM): string {
  const n = names.filter(Boolean);
  if (!n.length) return 'Hi there!';
  if (n.length > cfg.MAX_NAMED_IN_GREETING) return 'Hi everyone!';
  if (n.length === 1) return `Hi ${n[0]}!`;
  return `Hi ${n.slice(0, -1).join(', ')}${n.length > 2 ? ',' : ''} and ${n[n.length - 1]}!`;
}

export type Recipients = {
  to: string;
  cc: string[];
  bcc: string[];
  names: string[];
  contacts: Contact[];
  warnings: string[];
  skip?: string;
};

/** To = first non-staff contact. CC = every other contact plus ALWAYS_CC. BCC = cfg.BCC. Staff addresses are never contacts. */
export function recipients(row: Row, opts: Partial<MergeConfig> = {}): Recipients {
  const o: MergeConfig = { ...MM, ...opts };
  const contacts = gatherContacts(row, o).filter((c) => !c.email.endsWith(o.TEAM_DOMAIN));
  const out: Recipients = { to: '', cc: [], bcc: [], names: [], contacts, warnings: [] };
  if (!contacts.length) {
    out.skip = 'no contact email on the row';
    return out;
  }
  out.to = contacts[0].email;
  const others = o.CC_ALL_CONTACTS ? contacts.slice(1).map((c) => c.email) : [];
  const always = o.ALWAYS_CC.map((e) => e.toLowerCase()).filter((e) => e !== out.to);
  const seen = new Set<string>([out.to]);
  out.cc = [...others, ...always].filter((e) => (seen.has(e) ? false : (seen.add(e), true)));
  out.bcc = o.BCC.map((e) => e.toLowerCase()).filter((e) => !seen.has(e));
  if (out.cc.length > o.MAX_CC) out.skip = `more than ${o.MAX_CC} CC recipients (${out.cc.length})`;
  out.names = contacts.filter((c) => c.greeting).map((c) => c.greeting);
  if (!out.names.length) out.warnings.push('no greeting name on the row');
  const generic = contacts.filter(
    (c) => !c.name && (/inbox/i.test(c.role) || /^(info|admissions|contact|hello|office)@/i.test(c.email)),
  );
  if (generic.length === contacts.length) out.warnings.push('generic inbox only');
  return out;
}

/* ---------------- rendering ---------------- */

export function render(text: unknown, vars: Record<string, unknown>): { text: string; missing: string[]; placeholder: boolean } {
  const lower: Record<string, unknown> = {};
  for (const k of Object.keys(vars)) lower[k.toLowerCase()] = vars[k];
  const missing: string[] = [];
  const out = String(text ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, key: string) => {
    const v = lower[key.toLowerCase()];
    if (v === undefined || v === null || String(v).trim() === '') {
      missing.push(key);
      return m;
    }
    return String(v);
  });
  return { text: out, missing, placeholder: /\[PLACEHOLDER|\[Jay fills in|\[confirm/i.test(out) };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain text with the signature marker to HTML, in Jay's format: Arial, size 4, lines separated by <br>. */
export function bodyToHtml(text: string, sigText: string, cfg: MergeConfig = MM): string {
  let html = escapeHtml(text)
    .replace(/\r?\n/g, '<br>')
    .replace(/(https?:\/\/[^\s<]*[^\s<.,;:!?)])/g, '<a href="$1">$1</a>');
  const sigIsHtml = /<(div|br|p|table|tbody|tr|td|span|a|img|b|i|u|font|strong|em)\b[^>]*>/i.test(sigText || '');
  const sigHtml = sigIsHtml ? sigText : escapeHtml(sigText || '').replace(/\r?\n/g, '<br>');
  html = html.split(escapeHtml(cfg.SIG_MARK)).join(sigHtml);
  return `<div dir="ltr"><font face="arial, sans-serif" size="4">${html}</font></div>`;
}

export function stripHtml(s: string): string {
  return String(s ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ---------------- lint ---------------- */

/** Reasons a rendered message must not be drafted. Lint the body without the signature. One shared list for every sender. */
export function lint(subject: string, body: string, opts: { test?: boolean } = {}, cfg: MergeConfig = MM): string[] {
  const reasons: string[] = [];
  const text = `${subject ?? ''}\n${body ?? ''}`;
  for (const [re, why] of cfg.BLOCK) if (re.test(text)) reasons.push(`has ${why}`);
  if (!opts.test && !cfg.SUBJECT_PREFIX_RE.test(String(subject ?? ''))) {
    reasons.push('subject must start with "Launchpad:" or "LiftOff:"');
  }
  return reasons;
}

/* ---------------- who gets skipped ---------------- */

export const isStudentRow = (row: Row | undefined | null): boolean =>
  Object.prototype.hasOwnProperty.call(row ?? {}, 'Student First');

export type TemplateLike = { key?: string; name?: string; notes?: string };

export function distinctTemplates(rows: Row[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows.filter((r) => !r._hidden)) {
    const k = String(r['Template'] ?? '').trim();
    if (k && !seen.has(k.toLowerCase())) {
      seen.add(k.toLowerCase());
      out.push(k);
    }
  }
  return out;
}

/** A row whose Template cell names another template is never mailed with this one. An empty cell matches any. */
export function matchesTemplate(row: Row, tpl: TemplateLike): boolean {
  const k = String(row['Template'] ?? '').trim().toLowerCase();
  if (!k) return true;
  return k === String(tpl.key ?? '').toLowerCase() || k === String(tpl.name ?? '').toLowerCase();
}

export function segmentCounts(rows: Row[], col = 'Template'): Record<string, { total: number; ready: number }> {
  const out: Record<string, { total: number; ready: number }> = {};
  for (const r of rows) {
    const k = String(r[col] ?? '').trim();
    if (!k) continue;
    const c = (out[k] ??= { total: 0, ready: 0 });
    c.total++;
    if (!String(r['Verify'] ?? '').trim() && !(isStudentRow(r) && String(r['Last Contacted'] ?? '').trim())) c.ready++;
  }
  return out;
}

/** A reason to skip this row before any work, or ''. */
export function skipReason(row: Row, tpl: TemplateLike, opts: { includeUnverified?: boolean } = {}, cfg: MergeConfig = MM): string {
  if (row._hidden) return 'hidden by a filter';
  if (cfg.SKIP_STATUS_RE.test(String(row['Status'] ?? ''))) return `status is ${row['Status']}`;
  if (String(row['Verify'] ?? '').trim() && !opts.includeUnverified) return `flagged in Verify: ${String(row['Verify']).slice(0, 60)}`;
  if (isStudentRow(row) && String(row['Last Contacted'] ?? '').trim()) return 'already contacted (Last Contacted is filled)';
  const next = String(row['Next Step'] ?? '');
  if (cfg.SKIP_NEXT_STEP_RE.test(next) && !/\[ignore-next-step\]/i.test(tpl.notes ?? '')) {
    return `live conversation (Next Step: ${next.slice(0, 50)})`;
  }
  return '';
}

/* ---------------- test gate ---------------- */

export const daysBetween = (a: Date, b: Date): number => Math.floor((b.getTime() - a.getTime()) / 864e5);

export type TestRecord = { template_key: string; content_hash: string; tested_at: Date; approved: boolean };

/** Has this exact template text been tested within APPROVAL_DAYS? */
export function approvedFor(tests: TestRecord[], templateKey: string, hash: string, now: Date, cfg: MergeConfig = MM): boolean {
  return tests.some(
    (t) =>
      t.approved &&
      t.template_key.toLowerCase() === templateKey.toLowerCase() &&
      t.content_hash === hash &&
      daysBetween(t.tested_at, now) <= cfg.APPROVAL_DAYS,
  );
}

/* ---------------- sending clock and inbox signals ---------------- */

/** Minutes to wait so the next batch lands inside the send window. hour and minute are the current Philly clock. */
export function sendDelayMinutes(hour: number, minute: number, gapMin: number, startHour: number, endHour: number): number {
  const total = hour * 60 + minute + gapMin;
  const mod = total % 1440;
  if (mod >= startHour * 60 && mod < endHour * 60) return gapMin;
  if (mod < startHour * 60) return gapMin + (startHour * 60 - mod);
  return gapMin + (1440 - mod) + startHour * 60;
}

export function isAutoReply(subject: string, body: string): boolean {
  return /automatic reply|auto-?reply|out of (the )?office|away from (my )?(desk|email)|maternity leave|on leave until/i.test(
    `${subject ?? ''} ${String(body ?? '').slice(0, 400)}`,
  );
}

export type BounceKind = 'Mailbox full' | 'Address not found' | 'Blocked' | 'Bounced';

export function bounceMatches(body: string, addrs: string[]): Array<{ addr: string; kind: BounceKind; detail: string }> {
  const text = String(body ?? '');
  const low = text.toLowerCase();
  const kind: BounceKind = /inbox is full|over quota|mailbox (is )?full|5\.2\.2/i.test(text)
    ? 'Mailbox full'
    : /not found|does not exist|doesn.t exist|couldn.t be found|unable to receive|no such user|5\.1\.1|5\.2\.1|account .{0,40}disabled|is disabled/i.test(text)
      ? 'Address not found'
      : /blocked|spam|policy|5\.7\.\d/i.test(text)
        ? 'Blocked'
        : 'Bounced';
  const detail = (text.match(/(\d{3}[ -][245]\.\d\.\d[^\r\n]{0,90})/) ?? [])[1] ?? text.replace(/\s+/g, ' ').slice(0, 100);
  return addrs.filter((a) => low.includes(String(a).toLowerCase())).map((addr) => ({ addr, kind, detail }));
}
