import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bridgeAuthorized, parseResults, toOutbox } from '../bridge.ts';
import { applyDailyCap, planBatch } from '../planner.ts';

const TOKEN = 'a'.repeat(40);

test('token check: right token passes', () => assert.equal(bridgeAuthorized(`Bearer ${TOKEN}`, TOKEN), true));
test('token check: wrong, missing, malformed headers fail', () => {
  assert.equal(bridgeAuthorized(`Bearer ${'b'.repeat(40)}`, TOKEN), false);
  assert.equal(bridgeAuthorized(null, TOKEN), false);
  assert.equal(bridgeAuthorized(TOKEN, TOKEN), false);
  assert.equal(bridgeAuthorized(`bearer ${TOKEN}`, TOKEN), false);
  assert.equal(bridgeAuthorized(`Bearer ${TOKEN} `, TOKEN), false);
});
test('token check: an unset or short token never authorizes, even when the header matches', () => {
  assert.equal(bridgeAuthorized('Bearer ', undefined), false);
  assert.equal(bridgeAuthorized('Bearer ', ''), false);
  assert.equal(bridgeAuthorized('Bearer short', 'short'), false);
});

test('outbox carries only what a draft needs and drops rows with no content', () => {
  const out = toOutbox([
    { id: 'i1', to_addr: 'a@x.example', cc_addrs: ['b@x.example'], bcc_addrs: null, subject: 'LiftOff: hi', body_plain: 'hi', body_html: '<div>hi</div>', plain_only: false, attachments: ['drive1'] },
    { id: 'i2', to_addr: null, cc_addrs: [], bcc_addrs: [], subject: 's', body_plain: 'b', body_html: null, plain_only: null, attachments: null },
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(Object.keys(out[0]).sort(), ['attachments', 'bcc', 'cc', 'html', 'id', 'plain', 'plainOnly', 'subject', 'to']);
  assert.deepEqual(out[0].bcc, []);
});

const ID = '11111111-1111-4111-8111-111111111111';
test('results: valid ok and failed results parse', () => {
  const r = parseResults({ results: [{ id: ID, ok: true, draftId: 'd', threadId: 't' }, { id: ID, ok: false, error: 'no access to file' }] });
  assert.ok(r.ok && r.results.length === 2);
  if (r.ok) { assert.equal(r.results[1].error, 'no access to file'); assert.equal(r.results[1].draftId, null); }
});
test('results: bad shapes are refused', () => {
  assert.equal(parseResults(null).ok, false);
  assert.equal(parseResults({ results: 'x' }).ok, false);
  assert.equal(parseResults({ results: [{ id: 'nope', ok: true }] }).ok, false);
  assert.equal(parseResults({ results: [{ id: ID, ok: true }] }).ok, false);             // ok needs draft and thread ids
  assert.equal(parseResults({ results: Array.from({ length: 101 }, () => ({ id: ID, ok: false })) }).ok, false);
});
test('results: a failure with no message still carries one; long text is cut; ok:"true" is not ok', () => {
  const r = parseResults({ results: [{ id: ID, ok: 'true', error: 'x'.repeat(900) }, { id: ID, ok: false }] });
  assert.ok(r.ok);
  if (r.ok) { assert.equal(r.results[0].ok, false); assert.equal(r.results[0].error?.length, 500); assert.match(r.results[1].error ?? '', /failure/); }
});

test('daily cap: the first N queued stay queued, the rest are skipped with a reason, others are untouched', () => {
  const mk = (id: string, status: 'queued' | 'skipped') => ({ org_id: id, org_name: id, status, reason: '', warnings: [], contact_id: null, to: '', cc: [], bcc: [], subject: '', plain: '', html: '', windows: [], attachments: [], plainOnly: false });
  const plan = { items: [mk('a', 'queued'), mk('b', 'skipped'), mk('c', 'queued'), mk('d', 'queued')], counts: { queued: 3, skipped: 1, blocked: 0 } };
  const r = applyDailyCap(plan, 748, 750);
  assert.deepEqual(r.items.map((i) => i.status), ['queued', 'skipped', 'queued', 'skipped']);
  assert.match(r.items[3].reason, /daily limit of 750 reached \(748 already today\)/);
  assert.deepEqual(r.counts, { queued: 2, skipped: 2, blocked: 0 });
  assert.equal(applyDailyCap(planBatch({ template: { key: 'k', name: 'k', subject: 'x', body: 'x', attachments: [], flags: [] }, signature: { text: '' }, orgs: [], now: new Date() }), 900, 750).items.length, 0);
});
