import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBatch, type PlanOrg, type PlanTemplate } from '../planner.ts';

const NOW = new Date('2026-12-09T15:00:00Z');
const contact = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Dana Lee', greeting: 'Dana', role: 'Counselor', email: 'dana@school.example', is_champion: false,
  position: 0, is_active: true, do_not_contact: false, bounced_at: null, ...over,
});
const org = (over: Partial<PlanOrg> = {}): PlanOrg => ({
  id: 'o1', name: 'Westview High School', status: 'Prospect', pipeline: 'Foundations', legacy_next_step: null, legacy_verify: null,
  org_contacts: [contact()], ...over,
} as PlanOrg);
const tpl = (over: Partial<PlanTemplate> = {}): PlanTemplate => ({
  key: 'liftoff-intro', name: 'LiftOff intro', subject: 'LiftOff: paid tech apprenticeship for young adults 18 to 24',
  body: '{{Greeting}}\n\nWe\'d love to share LiftOff with the young adults at {{Org}}.\n\nThank you!\n\n{{Signature}}', attachments: [], flags: [], ...over,
});
const sig = { text: 'Yours in service,\nJay', html: null };
const run = (o: Partial<Parameters<typeof planBatch>[0]> = {}) => planBatch({ template: tpl(), signature: sig, orgs: [org()], now: NOW, ...o });

test('a clean org is queued with To, BCC Jay and Nick, greeting, and the signature in both bodies', () => {
  const p = run().items[0];
  assert.equal(p.status, 'queued');
  assert.equal(p.to, 'dana@school.example');
  assert.deepEqual(p.bcc.sort(), ['jay@launchpadphilly.org', 'nick@launchpadphilly.org']);
  assert.match(p.plain, /^Hi Dana!/);
  assert.match(p.plain, /Yours in service,\nJay$/);
  assert.match(p.html, /^<div dir="ltr"><font face="arial, sans-serif" size="4">/);
  assert.match(p.html, /Yours in service,<br>Jay/);
  assert.equal(p.contact_id, 'c1');
});

test('status that never gets mail is skipped with the reason', () => {
  const p = run({ orgs: [org({ status: 'Declined' })] }).items[0];
  assert.equal(p.status, 'skipped');
  assert.match(p.reason, /status is Declined/);
});

test('Verify flag skips unless includeUnverified', () => {
  const o = org({ legacy_verify: 'check this address' });
  assert.match(run({ orgs: [o] }).items[0].reason, /flagged in Verify/);
  assert.equal(run({ orgs: [o], includeUnverified: true }).items[0].status, 'queued');
});

test('a live conversation (Next Step says await) is skipped unless the template says ignore-next-step', () => {
  const o = org({ legacy_next_step: 'Awaiting reply from principal' });
  assert.match(run({ orgs: [o] }).items[0].reason, /live conversation/);
  assert.equal(run({ orgs: [o], template: tpl({ flags: ['ignore-next-step'] }) }).items[0].status, 'queued');
});

test('same org and template inside 7 days is skipped; 8 days is fine', () => {
  const day = (n: number) => new Date(NOW.getTime() - n * 864e5).toISOString();
  assert.match(run({ recent: [{ org_id: 'o1', template_key: 'liftoff-intro', created_at: day(3) }] }).items[0].reason, /already drafted or sent 3d ago/);
  assert.equal(run({ recent: [{ org_id: 'o1', template_key: 'liftoff-intro', created_at: day(8) }] }).items[0].status, 'queued');
  assert.equal(run({ recent: [{ org_id: 'o1', template_key: 'other', created_at: day(1) }] }).items[0].status, 'queued');
});

test('skip-replied only applies when the template carries the flag', () => {
  const replied = new Set(['o1']);
  assert.equal(run({ repliedOrgIds: replied }).items[0].status, 'queued');
  assert.match(run({ repliedOrgIds: replied, template: tpl({ flags: ['skip-replied'] }) }).items[0].reason, /wrote to us/);
});

test('no usable contact is skipped; bounced and do-not-contact addresses are never used', () => {
  const o = org({ org_contacts: [contact({ bounced_at: '2026-12-01T00:00:00Z' }), contact({ id: 'c2', email: 'x@school.example', do_not_contact: true })] });
  assert.match(run({ orgs: [o] }).items[0].reason, /no contact email/);
});

test('CC every other contact, never a staff address', () => {
  const o = org({ org_contacts: [contact(), contact({ id: 'c2', email: 'pat@school.example', name: 'Pat', greeting: 'Pat', position: 1 }), contact({ id: 'c3', email: 'nick@launchpadphilly.org', position: 2 })] });
  const p = run({ orgs: [o] }).items[0];
  assert.deepEqual(p.cc, ['pat@school.example']);
  assert.match(p.plain, /^Hi Dana and Pat!/);
});

test('lint blocks: dollar amount, em dash, ET wording, wrong subject prefix', () => {
  const bad = (over: Partial<PlanTemplate>, re: RegExp) => {
    const p = run({ template: tpl(over) }).items[0];
    assert.equal(p.status, 'blocked'); assert.match(p.reason, re);
  };
  bad({ body: 'Hi\n\nPaid $15 an hour.\n\n{{Signature}}' }, /dollar amount/);
  bad({ body: 'Hi — there\n\n{{Signature}}' }, /em dash/);
  bad({ body: 'Come at 5 PM ET\n\n{{Signature}}' }, /Eastern-time/);
  bad({ subject: 'Paid apprenticeship' }, /subject must start/);
});

test('subject prefix check is case-insensitive', () => {
  assert.equal(run({ template: tpl({ subject: 'Liftoff: paid tech apprenticeship' }) }).items[0].status, 'queued');
});

test('unfilled token and placeholder text block the draft', () => {
  assert.match(run({ template: tpl({ body: 'Hi {{Nope}}\n\n{{Signature}}' }) }).items[0].reason, /unfilled token: Nope/);
  assert.match(run({ template: tpl({ body: '[PLACEHOLDER date]\n\n{{Signature}}' }) }).items[0].reason, /placeholder/);
});

test('windows: filled from the supplied list, and a template that needs them is skipped when there are none', () => {
  const t = tpl({ key: 'visit', subject: 'Launchpad: visit windows', body: '{{Greeting}}\n\nCould we visit?\n{{Windows}}\n\nThank you!\n\n{{Signature}}' });
  const none = run({ template: t }).items[0];
  assert.equal(none.status, 'skipped'); assert.match(none.reason, /no open windows/);
  const some = run({ template: t, windows: { o1: ['Tue Jan 13, 8:00 to 9:00 AM', 'Wed Jan 14, 8:00 to 9:00 AM'] } }).items[0];
  assert.equal(some.status, 'queued');
  assert.match(some.plain, /- Tue Jan 13, 8:00 to 9:00 AM\n- Wed Jan 14/);
  assert.equal(some.windows.length, 2);
});

test('the same org twice in one batch is only planned once', () => {
  const r = run({ orgs: [org(), org()] });
  assert.equal(r.items[0].status, 'queued');
  assert.match(r.items[1].reason, /already in this batch/);
});

test('counts add up and the plain flag is carried', () => {
  const r = run({ orgs: [org(), org({ id: 'o2', status: 'Declined' }), org({ id: 'o3', legacy_verify: 'x' })], template: tpl({ flags: ['plain'] }) });
  assert.deepEqual(r.counts, { queued: 1, skipped: 2, blocked: 0 });
  assert.equal(r.items[0].plainOnly, true);
});
