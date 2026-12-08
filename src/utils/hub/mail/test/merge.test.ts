import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../merge.ts';
import { templateHash } from '../hash.ts';

const D = (s: string) => new Date(s + 'T12:00:00Z');

/* ---- ported from apps-script/outreach/test/merge.test.js ---- */

test('recipients: To is champion, CC is every other contact, BCC is Jay and Nick', () => {
  const r = M.recipients({
    'Launchpad Champion': 'Kathy Smith', 'Champion Email': 'kathy@school.org',
    'Contact 1 Name': 'Pat Lee', 'Contact 1 Email': 'pat@school.org',
    'Contact 2 Name': 'Sam Roe', 'Contact 2 Email': 'sam@school.org',
  });
  assert.equal(r.to, 'kathy@school.org');
  assert.deepEqual(r.cc, ['pat@school.org', 'sam@school.org']);
  assert.deepEqual(r.bcc, ['nick@launchpadphilly.org', 'jay@launchpadphilly.org']);
});

test('recipients: staff addresses on the row are not contacts and not CC', () => {
  const r = M.recipients({ 'Contact 1 Name': 'Pat', 'Contact 1 Email': 'pat@school.org', 'Contact 2 Email': 'nick@launchpadphilly.org' });
  assert.deepEqual(r.cc, []);
});

test('recipients: More Contacts are CC, on-leave notes are dropped, no email lost to the cap', () => {
  const more = Array.from({ length: 20 }, (_, i) => `Person ${i} <p${i}@big.org>`).join('; ') + '; Sabbatical Person (on sabbatical) <away@big.org>';
  const r = M.recipients({ 'Contact 1 Name': 'Lead', 'Contact 1 Email': 'lead@big.org', 'More Contacts': more });
  assert.equal(r.cc.length, 20);
  assert.ok(!r.cc.includes('away@big.org'));
  assert.ok(!r.skip, 'MAX_CC is 30 so 20 is fine');
});

test('recipients: more than MAX_CC is blocked, not trimmed', () => {
  const more = Array.from({ length: 40 }, (_, i) => `p${i}@big.org`).join('; ');
  const r = M.recipients({ 'Contact 1 Email': 'lead@big.org', 'More Contacts': more });
  assert.match(r.skip ?? '', /more than 30/);
});

test('greeting: names, and everyone when more than three', () => {
  assert.equal(M.greeting(['Ann']), 'Hi Ann!');
  assert.equal(M.greeting(['Ann', 'Bo']), 'Hi Ann and Bo!');
  assert.equal(M.greeting(['Ann', 'Bo', 'Cy']), 'Hi Ann, Bo, and Cy!');
  assert.equal(M.greeting(['A', 'B', 'C', 'D']), 'Hi everyone!');
  assert.equal(M.greeting([]), 'Hi there!');
});

test('lint: blocks dollar amounts, em dashes, college credit, hourly, Eastern time, bad subject prefix', () => {
  assert.deepEqual(M.lint('Launchpad: hi', 'Apply now. We would love to see you.'), []);
  assert.ok(M.lint('Launchpad: hi', 'Earn $1,500 this summer').some((x) => /dollar/.test(x)));
  assert.ok(M.lint('Launchpad: hi', 'Great — really').some((x) => /em dash/.test(x)));
  assert.ok(M.lint('LiftOff: hi', 'You may get college credit').some((x) => /college credit/.test(x)));
  assert.ok(M.lint('LiftOff: hi', 'paid hourly').some((x) => /hourly/.test(x)));
  assert.ok(M.lint('LiftOff: hi', 'at 3 PM ET').some((x) => /Eastern/.test(x)));
  assert.ok(M.lint('Hello there', 'fine').some((x) => /subject must start/.test(x)));
  assert.deepEqual(M.lint('Hello there', 'fine', { test: true }), []);
});

test('lint: Et al and lowercase et are fine, ET and Eastern Time are blocked', () => {
  assert.deepEqual(M.lint('Launchpad: x', 'Smith et al agree. Set up a call.'), []);
  assert.ok(M.lint('Launchpad: x', 'at 3 PM ET').length);
  assert.ok(M.lint('Launchpad: x', 'Eastern Time works').length);
});

test('skip: hidden by filter, status, Verify flag, live conversation, and the ignore flag', () => {
  const tpl = { notes: '' };
  assert.match(M.skipReason({ _hidden: true }, tpl), /filter/);
  assert.match(M.skipReason({ Status: 'not a good fit' }, tpl), /status/);
  assert.match(M.skipReason({ Verify: 'C1: no name' }, tpl), /Verify/);
  assert.equal(M.skipReason({ Verify: 'C1: no name' }, tpl, { includeUnverified: true }), '');
  assert.match(M.skipReason({ 'Next Step': 'Await Raheem room for 11/17' }, tpl), /live conversation/);
  assert.equal(M.skipReason({ 'Next Step': 'Await Raheem room' }, { notes: 'confirm [ignore-next-step]' }), '');
  assert.equal(M.skipReason({ 'Next Step': 'Confirmed Thu 10/29' }, tpl), '');
});

test('html: escapes text, links urls, inserts the html signature, keeps plain signature safe', () => {
  const body = 'Hi <b>there</b>!\nSee https://x.org/a?b=1 now.\n' + M.MM.SIG_MARK;
  const h = M.bodyToHtml(body, '<div class="sig">Yours in service,<br>Jay</div>');
  assert.ok(h.includes('&lt;b&gt;there&lt;/b&gt;'));
  assert.ok(h.includes('<a href="https://x.org/a?b=1">'));
  assert.ok(h.includes('<div class="sig">Yours in service,<br>Jay</div>'));
  assert.ok(!h.includes(M.MM.SIG_MARK));
  assert.ok(h.startsWith('<div dir="ltr"><font face="arial, sans-serif" size="4">'), "Jay's Gmail format rule");
  const h2 = M.bodyToHtml('Hi\n' + M.MM.SIG_MARK, 'Jay <jay@x.org>');
  assert.ok(h2.includes('Jay &lt;jay@x.org&gt;'));
  assert.equal(M.stripHtml('Yours in service,<br>Jay &amp; Nick'), 'Yours in service,\nJay & Nick');
});

test('html: trailing punctuation stays out of links', () => {
  const h = M.bodyToHtml('Apply at https://x.org/apply. Or (https://y.org/z), thanks!', '');
  assert.ok(h.includes('<a href="https://x.org/apply">https://x.org/apply</a>.'));
  assert.ok(h.includes('<a href="https://y.org/z">https://y.org/z</a>),'));
});

test('render: unfilled tokens and placeholders are reported', () => {
  const r = M.render('Hi {{Greeting}} {{Window 1}} [PLACEHOLDER: x]', { Greeting: 'Ann' });
  assert.deepEqual(r.missing, ['Window 1']);
  assert.ok(r.placeholder);
});

/* ---- test gate (hub version: rows in template_tests, hash covers every field) ---- */

test('approval: needs the same hash, expires, and a test must exist first', () => {
  const now = D('2026-11-02'), tested = D('2026-11-01');
  const tests = [{ template_key: 'Wave 2', content_hash: 'aaa', tested_at: tested, approved: true }];
  assert.ok(M.approvedFor(tests, 'Wave 2', 'aaa', now));
  assert.ok(!M.approvedFor(tests, 'Wave 2', 'bbb', now), 'edited template needs a new test');
  assert.ok(!M.approvedFor(tests, 'Wave 3', 'aaa', now));
  assert.ok(!M.approvedFor(tests, 'Wave 2', 'aaa', D('2026-12-20')), 'approval expires');
  assert.ok(!M.approvedFor([{ ...tests[0], approved: false }], 'Wave 2', 'aaa', now), 'a drafted test that was not approved does not count');
});

test('template hash changes when ANY field changes (subject, body, attachments, notes, signature)', () => {
  const base = { subject: 'LiftOff: hi', body: 'Body', attachments: ['f1'], notes: '[skip-replied]' };
  const h = templateHash(base, 'sig');
  assert.equal(h, templateHash({ ...base }, 'sig'));
  assert.notEqual(h, templateHash({ ...base, subject: 'LiftOff: hey' }, 'sig'));
  assert.notEqual(h, templateHash({ ...base, body: 'Body!' }, 'sig'));
  assert.notEqual(h, templateHash({ ...base, attachments: ['f1', 'f2'] }, 'sig'));
  assert.notEqual(h, templateHash({ ...base, notes: '' }, 'sig'));
  assert.notEqual(h, templateHash(base, 'sig2'));
});

/* ---- fixes called out in the hub plan ---- */

test('lint: subject prefix is case-insensitive (known bug 6)', () => {
  assert.deepEqual(M.lint('Liftoff: hi', 'fine'), []);
  assert.deepEqual(M.lint('LIFTOFF: hi', 'fine'), []);
  assert.deepEqual(M.lint('launchpad: hi', 'fine'), []);
  assert.ok(M.lint('LiftOff hi', 'fine').some((x) => /subject must start/.test(x)));
});

/* ---- helpers with their own rules ---- */

test('templates: a row naming another template is never mailed with this one; empty matches any', () => {
  const tpl = { key: 'C', name: 'College C' };
  assert.ok(M.matchesTemplate({ Template: 'C' }, tpl));
  assert.ok(M.matchesTemplate({ Template: 'college c' }, tpl));
  assert.ok(M.matchesTemplate({ Template: '' }, tpl));
  assert.ok(!M.matchesTemplate({ Template: 'G' }, tpl));
  assert.deepEqual(M.distinctTemplates([{ Template: 'C' }, { Template: 'c' }, { Template: 'G' }, { Template: 'X', _hidden: true }]), ['C', 'G']);
});

test('segment counts: ready means Verify blank; student rows also need Last Contacted blank', () => {
  const rows = [
    { Template: 'C', Verify: '' },
    { Template: 'C', Verify: 'check' },
    { Template: 'S', 'Student First': 'A', Verify: '', 'Last Contacted': '' },
    { Template: 'S', 'Student First': 'B', Verify: '', 'Last Contacted': '10/1/2026' },
  ];
  assert.deepEqual(M.segmentCounts(rows), { C: { total: 2, ready: 1 }, S: { total: 2, ready: 1 } });
});

test('send window: a batch that would land outside 8 AM to 8 PM waits for the window', () => {
  assert.equal(M.sendDelayMinutes(10, 0, 10, 8, 20), 10);     // inside the window: normal gap
  assert.equal(M.sendDelayMinutes(19, 55, 10, 8, 20), 725);   // lands 8:05 PM: waits until 8 AM
  assert.equal(M.sendDelayMinutes(6, 0, 10, 8, 20), 120);     // lands 6:10 AM: waits until 8 AM
});

test('auto replies are told apart from people writing back', () => {
  assert.ok(M.isAutoReply('Automatic reply: Launchpad', ''));
  assert.ok(M.isAutoReply('Re: hi', 'I am out of the office until Monday'));
  assert.ok(!M.isAutoReply('Re: hi', 'Thursday works for us'));
});

test('bounces: matches the failed address and classifies the reason', () => {
  const body = 'Delivery failed. 550 5.1.1 The email account that you tried to reach does not exist. dead@school.org';
  const b = M.bounceMatches(body, ['dead@school.org', 'ok@school.org']);
  assert.equal(b.length, 1);
  assert.equal(b[0].addr, 'dead@school.org');
  assert.equal(b[0].kind, 'Address not found');
  assert.equal(M.bounceMatches('mailbox full 5.2.2 a@b.org', ['a@b.org'])[0].kind, 'Mailbox full');
});

test('skip: hub lifecycle statuses that mean stop (Declined, On hold, Not responsive) are skipped too', () => {
  for (const status of ['Declined', 'On hold', 'Not responsive', 'Not a good fit']) assert.match(M.skipReason({ Status: status }, { notes: '' }), /status/);
  for (const status of ['Prospect', 'Outreach 1', 'Active partner', 'Signed']) assert.equal(M.skipReason({ Status: status }, { notes: '' }), '');
});

import { orgToRow } from '../org-row.ts';
test('org row: champion first, unusable contacts left out, overflow goes to More Contacts, rules then apply', () => {
  const c = (name: string, email: string | null, o: object = {}) => ({ name, greeting: name, role: 'Counselor', email, is_champion: false, position: 0, is_active: true, do_not_contact: false, bounced_at: null, ...o });
  const contacts = [
    c('Dana', 'dana@x.example', { is_champion: true, position: 0 }),
    c('Sam', 'sam@x.example', { position: 1 }),
    c('Gone', 'gone@x.example', { position: 2, is_active: false }),
    c('Bounced', 'bad@x.example', { position: 3, bounced_at: '2026-11-01T00:00:00Z' }),
    c('NoMail', null, { position: 4 }),
    ...[5, 6, 7, 8, 9, 10].map((n) => c('P' + n, `p${n}@x.example`, { position: n })),
  ];
  const row = orgToRow({ name: 'X School', status: 'Prospect', legacy_next_step: null, legacy_verify: null }, contacts);
  const r = M.recipients(row);
  assert.equal(r.to, 'dana@x.example');
  assert.ok(r.cc.includes('sam@x.example') && r.cc.includes('p10@x.example'));
  assert.ok(!r.cc.includes('gone@x.example') && !r.cc.includes('bad@x.example'));
  assert.equal(r.cc.length, 7);
  assert.match(String(row['More Contacts']), /p10@x\.example/);
  assert.match(M.skipReason(orgToRow({ name: 'Y', status: 'Declined', legacy_next_step: null, legacy_verify: null }, contacts), { notes: '' }), /status/);
});
