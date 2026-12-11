import test from 'node:test';
import assert from 'node:assert/strict';
import { nudgeSegment, segmentTally, type SegmentInput } from '../segments.ts';

const a = (statuses: SegmentInput['statuses'], o: Partial<SegmentInput> = {}): SegmentInput =>
  ({ statuses, collegeWarning: false, collegeWarningResolved: false, ...o });

test('segments: Step 1 not started, or no step rows at all, is N', () => {
  assert.equal(nudgeSegment(a({ 1: 'not_started' })), 'N');
  assert.equal(nudgeSegment(a({})), 'N');
});

test('segments: Step 1 started but not complete is S', () => {
  for (const s of ['in_progress', 'submitted', 'needs_attention'] as const) assert.equal(nudgeSegment(a({ 1: s })), 'S', s);
});

test('segments: Step 1 complete splits on the parent form', () => {
  assert.equal(nudgeSegment(a({ 1: 'complete', 2: 'complete' })), 'R-A');
  assert.equal(nudgeSegment(a({ 1: 'complete', 2: 'not_started' })), 'R-B');
  assert.equal(nudgeSegment(a({ 1: 'complete' })), 'R-B');
});

test('segments: an unresolved college flag holds the student whatever their steps', () => {
  assert.equal(nudgeSegment(a({ 1: 'complete', 2: 'complete' }, { collegeWarning: true })), 'HOLD');
  assert.equal(nudgeSegment(a({ 1: 'not_started' }, { collegeWarning: true })), 'HOLD');
  // resolved flag: back to the normal rules
  assert.equal(nudgeSegment(a({ 1: 'complete', 2: 'complete' }, { collegeWarning: true, collegeWarningResolved: true })), 'R-A');
});

test('segments: short answers already in means no nudge', () => {
  assert.equal(nudgeSegment(a({ 1: 'complete', 2: 'complete', 3: 'complete' })), 'DONE');
  assert.equal(nudgeSegment(a({ 1: 'complete', 3: 'submitted' })), 'DONE');
  assert.equal(nudgeSegment(a({ 1: 'complete', 3: 'in_progress' })), 'R-B');
});

test('segments: tally has every segment, zero when empty', () => {
  const t = segmentTally([a({ 1: 'complete', 2: 'complete' }), a({}), a({}), a({ 1: 'in_progress' })]);
  assert.deepEqual(t, { 'R-A': 1, 'R-B': 0, S: 1, N: 2, HOLD: 0, DONE: 0 });
});
