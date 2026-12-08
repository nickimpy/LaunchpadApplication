import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ORG_STATUSES, STATUS_NEEDS_REASON, parseDate, validateStatusChange, validateProgram, validateLogEntry, contactPatch,
} from '../org-rules.ts';

const TODAY = '2026-12-08';
const NOW = new Date('2026-12-08T18:00:00Z');
const log = (o: Record<string, unknown> = {}) =>
  validateLogEntry({ channel: 'email', direction: 'out', summary: 'Sent the LiftOff note', nextStepText: '', nextStepDue: '', occurredOn: '', ...o }, TODAY, NOW);

test('dates: only real calendar dates in YYYY-MM-DD pass', () => {
  assert.equal(parseDate('2026-12-08'), '2026-12-08');
  assert.equal(parseDate(' 2026-02-28 '), '2026-02-28');
  assert.equal(parseDate('2028-02-29'), '2028-02-29'); // leap day
  for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '12/8/2026', '2026-1-1', '', null, undefined, 'tomorrow']) assert.equal(parseDate(bad), null, String(bad));
});

test('status: every listed value is accepted, anything else is not', () => {
  for (const s of ORG_STATUSES) {
    const r = validateStatusChange({ status: s, reason: STATUS_NEEDS_REASON.includes(s) ? 'because' : '' });
    assert.equal(r.ok, true, s);
  }
  const r = validateStatusChange({ status: 'Signed and sealed', reason: '' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.status);
});

test('status: On hold, Declined and Not a good fit need a reason; others do not', () => {
  for (const s of ['On hold', 'Declined', 'Not a good fit']) {
    const r = validateStatusChange({ status: s, reason: '   ' });
    assert.equal(r.ok, false, s);
    if (!r.ok) assert.match(r.errors.reason, /why/i);
  }
  const ok = validateStatusChange({ status: 'On hold', reason: ' Principal on leave until January ' });
  assert.equal(ok.ok && ok.value.reason, 'Principal on leave until January');
  const plain = validateStatusChange({ status: 'Outreach 2', reason: '' });
  assert.equal(plain.ok && plain.value.reason, null);
});

test('status: a reason over 500 characters is refused', () => {
  const r = validateStatusChange({ status: 'Declined', reason: 'x'.repeat(501) });
  assert.equal(r.ok, false);
});

test('program: values are checked and Foundations-only cannot carry a LiftOff stage', () => {
  assert.equal(validateProgram({ pipeline: 'Both', stage: 'Contacted' }).ok, true);
  assert.equal(validateProgram({ pipeline: 'LiftOff', stage: '' }).ok, true);
  const noStage = validateProgram({ pipeline: 'Foundations', stage: '' });
  assert.equal(noStage.ok && noStage.value.stage, null);
  const bad1 = validateProgram({ pipeline: 'Foundations', stage: 'Hosting' });
  assert.equal(bad1.ok, false);
  const bad2 = validateProgram({ pipeline: 'Everything', stage: '' });
  assert.equal(bad2.ok, false);
  const bad3 = validateProgram({ pipeline: 'LiftOff', stage: 'Winning' });
  assert.equal(bad3.ok, false);
});

test('log entry: needs a channel, a direction and a summary', () => {
  const r = log({ channel: 'carrier pigeon', direction: 'sideways', summary: '  ' });
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ['channel', 'direction', 'summary']);
  const ok = log();
  assert.equal(ok.ok && ok.value.summary, 'Sent the LiftOff note');
});

test('log entry: no date means now, a past date is midday Philly time, a far-future date is refused', () => {
  const now = log();
  assert.equal(now.ok && now.value.occurredAt, NOW.toISOString());
  const past = log({ occurredOn: '2026-11-19' });
  assert.equal(past.ok && past.value.occurredAt, '2026-11-19T17:00:00.000Z');
  assert.equal(log({ occurredOn: '2026-12-09' }).ok, true, 'one day ahead is allowed (late-night logging)');
  assert.equal(log({ occurredOn: '2026-12-20' }).ok, false);
  assert.equal(log({ occurredOn: '2026-02-30' }).ok, false);
});

test('log entry: a next-step date needs a next step and a real date', () => {
  const noText = log({ nextStepDue: '2026-12-15' });
  assert.equal(noText.ok, false);
  if (!noText.ok) assert.ok(noText.errors.nextStepText);
  const badDate = log({ nextStepText: 'Call back', nextStepDue: '12/15/2026' });
  assert.equal(badDate.ok, false);
  const ok = log({ nextStepText: 'Call back', nextStepDue: '2026-12-15' });
  assert.equal(ok.ok && ok.value.nextStepDue, '2026-12-15');
  const textOnly = log({ nextStepText: 'Wait for the bell schedule' });
  assert.equal(textOnly.ok && textOnly.value.nextStepDue, null);
});

test('log entry: a summary over 2,000 characters is refused', () => {
  assert.equal(log({ summary: 'x'.repeat(2001) }).ok, false);
  assert.equal(log({ summary: 'x'.repeat(2000) }).ok, true);
});

test('contact actions: only the four known actions, each writing one flag', () => {
  assert.deepEqual(contactPatch('do_not_contact'), { ok: true, value: { do_not_contact: true } });
  assert.deepEqual(contactPatch('allow_contact'), { ok: true, value: { do_not_contact: false } });
  assert.deepEqual(contactPatch('deactivate'), { ok: true, value: { is_active: false } });
  assert.deepEqual(contactPatch('reactivate'), { ok: true, value: { is_active: true } });
  assert.equal(contactPatch('delete').ok, false);
  assert.equal(contactPatch('').ok, false);
});
