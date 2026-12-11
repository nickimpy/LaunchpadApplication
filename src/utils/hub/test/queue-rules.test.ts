import test from 'node:test';
import assert from 'node:assert/strict';
import { batchState, type BatchSummary } from '../queue-rules.ts';

const NOW = new Date('2026-12-11T18:00:00Z');
const B = (o: Partial<BatchSummary> = {}): BatchSummary => ({
  batch_id: 'b1', template_key: 'liftoff-intro', kind: 'drafts', batch_status: 'open', created_at: '2026-12-11T17:58:00Z',
  total: 3, queued: 0, claimed: 0, drafted: 0, sent: 0, failed: 0, held_back: 0, ...o,
});

test('queue: fresh queued batch can be cancelled', () => {
  const s = batchState(B({ queued: 3 }), NOW);
  assert.equal(s.label, 'Queued');
  assert.equal(s.canCancel, true);
});

test('queue: queued for a while with nothing claimed points at the mailer trigger', () => {
  const s = batchState(B({ queued: 3, created_at: '2026-12-11T17:00:00Z' }), NOW);
  assert.equal(s.label, 'Waiting for the mailer');
  assert.equal(s.tone, 'warn');
});

test('queue: claimed messages show Drafting; all drafted shows ready and cannot be cancelled', () => {
  assert.equal(batchState(B({ claimed: 2, drafted: 1 }), NOW).label, 'Drafting');
  const s = batchState(B({ drafted: 3 }), NOW);
  assert.equal(s.label, 'Drafts ready in Gmail');
  assert.equal(s.canCancel, false);
});

test('queue: failures and cancelled batches', () => {
  assert.equal(batchState(B({ failed: 1, drafted: 2 }), NOW).label, '1 failed');
  const c = batchState(B({ batch_status: 'cancelled', drafted: 1 }), NOW);
  assert.equal(c.label, 'Cancelled');
  assert.match(c.detail, /still in Gmail/);
});

test('queue: a batch where every org was held back says so', () => {
  const s = batchState(B({ held_back: 3 }), NOW);
  assert.equal(s.label, 'Nothing to draft');
  assert.match(s.detail, /All 3/);
});

test('queue: counts from Postgres arrive as strings (bigint) and still work', () => {
  const s = batchState(B({ queued: '2' as unknown as number }), NOW);
  assert.equal(s.label, 'Queued');
});
