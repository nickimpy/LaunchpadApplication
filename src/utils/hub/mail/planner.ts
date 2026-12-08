/**
 * Outreach Hub: turn one template and a list of organizations into a batch plan. Pure: no database, no Gmail, no Next.
 * Same rules as planOne in launchpad/apps-script/outreach/MailMerge.js (mmPlan_), run on hub rows.
 * Each item ends up as one row in `messages`: queued (the bridge will draft it), skipped (a rule said no), or blocked (lint or an unfilled token).
 *
 * Drafts only. The 14-day test gate (approvedFor in merge.ts) guards real sends, which do not exist yet, so it is not applied here.
 */
import { MM, bodyToHtml, greeting, lint, recipients, render, skipReason, stripHtml, type MergeConfig } from './merge.ts';
import { orgToRow, type HubContact, type HubOrg } from './org-row.ts';

export type PlanTemplate = {
  key: string;
  name: string;
  subject: string;
  body: string;
  attachments: string[];
  flags: string[];          // 'ignore-next-step' | 'skip-replied' | 'pool:liftoff' | 'plain'
};

export type PlanOrg = HubOrg & { id: string; pipeline: string; org_contacts: Array<HubContact & { id?: string }> };

export type PlanInput = {
  template: PlanTemplate;
  signature: { text: string; html?: string | null };
  orgs: PlanOrg[];
  now: Date;
  includeUnverified?: boolean;
  /** Messages already queued, drafted, or sent. A repeat of the same org and template inside REDRAFT_DAYS is skipped. */
  recent?: Array<{ org_id: string; template_key: string; created_at: string }>;
  /** Orgs that wrote to us in the last REPLIED_DAYS days. Only used when the template has the skip-replied flag. */
  repliedOrgIds?: Set<string>;
  /** Visit windows to offer, per org id (from the Slot Inventory, later the slots table). Needed only when the template uses {{Window...}}. */
  windows?: Record<string, string[]>;
  redraftDays?: number;
  repliedDays?: number;
  cfg?: MergeConfig;
};

export type PlanStatus = 'queued' | 'skipped' | 'blocked';

export type PlanItem = {
  org_id: string;
  org_name: string;
  status: PlanStatus;
  reason: string;            // skip or block reason, '' when queued
  warnings: string[];
  contact_id: string | null; // the To contact
  to: string;
  cc: string[];
  bcc: string[];
  subject: string;
  plain: string;
  html: string;
  windows: string[];
  attachments: string[];
  plainOnly: boolean;
};

export type Plan = { items: PlanItem[]; counts: { queued: number; skipped: number; blocked: number } };

const DAY = 864e5;
const has = (flags: string[], f: string) => flags.map((x) => x.toLowerCase()).includes(f);

/** A queued/blocked item still carries what the preview needs; a skipped one carries only the reason. */
function blank(org: PlanOrg): PlanItem {
  return {
    org_id: org.id, org_name: org.name, status: 'skipped', reason: '', warnings: [], contact_id: null,
    to: '', cc: [], bcc: [], subject: '', plain: '', html: '', windows: [], attachments: [], plainOnly: false,
  };
}

export function planBatch(input: PlanInput): Plan {
  const cfg = input.cfg ?? MM;
  const tpl = input.template;
  const redraftDays = input.redraftDays ?? 7;
  const repliedDays = input.repliedDays ?? 30;
  const needsWindows = /\{\{\s*windows?\b/i.test(`${tpl.subject}\n${tpl.body}`);
  const seen = new Set<string>();
  const items: PlanItem[] = [];

  for (const org of input.orgs) {
    const item = blank(org);
    items.push(item);
    try {
      if (seen.has(org.id)) { item.reason = 'same organization already in this batch'; continue; }
      seen.add(org.id);

      const row = orgToRow(org, org.org_contacts);
      const why = skipReason(row, { key: tpl.key, name: tpl.name, notes: tpl.flags.map((f) => `[${f}]`).join(' ') }, { includeUnverified: input.includeUnverified }, cfg);
      if (why) { item.reason = why; continue; }

      const recent = (input.recent ?? []).find(
        (m) => m.org_id === org.id && m.template_key === tpl.key && (input.now.getTime() - new Date(m.created_at).getTime()) / DAY < redraftDays,
      );
      if (recent) {
        const d = Math.floor((input.now.getTime() - new Date(recent.created_at).getTime()) / DAY);
        item.reason = `already drafted or sent ${d}d ago`;
        continue;
      }

      const rec = recipients(row, { ALWAYS_CC: cfg.ALWAYS_CC, BCC: cfg.BCC });
      item.to = rec.to; item.cc = rec.cc; item.bcc = rec.bcc; item.warnings = rec.warnings.slice();
      if (rec.skip) { item.reason = rec.skip; continue; }
      const toContact = org.org_contacts.find((c) => (c.email ?? '').toLowerCase() === rec.to);
      item.contact_id = toContact?.id ?? null;

      if (has(tpl.flags, 'skip-replied') && input.repliedOrgIds?.has(org.id)) {
        item.reason = `someone there wrote to us in the last ${repliedDays} days: answer that thread instead`;
        continue;
      }

      const vars: Record<string, unknown> = {
        ...row,
        Greeting: greeting(rec.names, cfg), Org: org.name, School: org.name, Unit: '',
        'Contact First': rec.names[0] ?? '', Signature: cfg.SIG_MARK,
      };
      const wins = input.windows?.[org.id] ?? [];
      if (needsWindows) {
        if (!wins.length) { item.reason = `no open windows to offer ${has(tpl.flags, 'pool:liftoff') ? '(LiftOff pool)' : ''}`.trim(); continue; }
        wins.forEach((w, i) => { vars[`Window ${i + 1}`] = w; });
        vars['Windows'] = wins.map((w) => `- ${w}`).join('\n');
        item.windows = wins;
      }

      const subj = render(tpl.subject, vars);
      const body = render(tpl.body, vars);
      const bad = [...new Set([...subj.missing, ...body.missing])];
      if (bad.length) { item.status = 'blocked'; item.reason = `unfilled token: ${bad.join(', ')}`; continue; }
      if (subj.placeholder || body.placeholder) { item.status = 'blocked'; item.reason = 'template still has placeholder text'; continue; }
      const problems = lint(subj.text, body.text.split(cfg.SIG_MARK).join(''), {}, cfg);
      if (problems.length) { item.status = 'blocked'; item.reason = `blocked: ${problems.join('; ')}`; continue; }

      const sigText = input.signature.html || input.signature.text;
      item.subject = subj.text;
      item.plain = body.text.split(cfg.SIG_MARK).join(stripHtml(input.signature.text || stripHtml(sigText)));
      item.html = bodyToHtml(body.text, sigText, cfg);
      item.attachments = tpl.attachments;
      item.plainOnly = has(tpl.flags, 'plain');
      item.status = 'queued';
      item.reason = '';
    } catch (err) {
      item.status = 'blocked';
      item.reason = `error: ${(err as Error).message}`;
    }
  }

  const counts = { queued: 0, skipped: 0, blocked: 0 };
  for (const i of items) counts[i.status]++;
  return { items, counts };
}

/**
 * Daily limit (MM DAILY_CAP in the script: real emails drafted or sent per day). Queued items past the room left today
 * become skipped, in list order, so the batch stays valid and the rest can go tomorrow.
 */
export function applyDailyCap(plan: Plan, usedToday: number, cap: number): Plan {
  let room = Math.max(0, cap - usedToday);
  for (const item of plan.items) {
    if (item.status !== 'queued') continue;
    if (room > 0) { room--; continue; }
    item.status = 'skipped';
    item.reason = `daily limit of ${cap} reached (${usedToday} already today)`;
  }
  const counts = { queued: 0, skipped: 0, blocked: 0 };
  for (const i of plan.items) counts[i.status]++;
  return { items: plan.items, counts };
}
