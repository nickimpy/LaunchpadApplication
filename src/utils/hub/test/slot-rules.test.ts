import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, parseTime, slotBlock, slotClashes, validateSlot, type SlotLike } from '../slot-rules.ts';

const base = { kind: 'info session', status: 'open', slot_date: '2026-12-17', starts_at: '13:00', ends_at: '13:50' };

test('slots: times parse as 24 hour clock and format as 12 hour', () => {
  assert.equal(parseTime('13:30'), 810);
  assert.equal(parseTime('09:05:00'), 545);
  for (const bad of ['24:00', '9', '13:60', '', 'noon']) assert.equal(parseTime(bad), null, bad);
  assert.equal(formatTime('13:30'), '1:30 PM');
  assert.equal(formatTime('00:15'), '12:15 AM');
  assert.equal(formatTime('12:00:00'), '12:00 PM');
});

test('slots: a valid open slot passes and is normalized', () => {
  const r = validateSlot({ ...base, staff: 'Jay, Nick ', travel_to_min: '25' });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.value.staff, ['Jay', 'Nick']);
    assert.equal(r.value.travel_to_min, 25);
    assert.equal(r.value.travel_from_min, null);
    assert.equal(r.value.starts_at, '13:00');
  }
});

test('slots: end must be after start, date must be real', () => {
  const r = validateSlot({ ...base, slot_date: '2026-02-30', ends_at: '12:00' });
  assert.equal(r.ok, false);
  if (!r.ok) { assert.ok(r.errors.slot_date); assert.ok(r.errors.ends_at); }
});

test('slots: offered, hold and booked need a school or event name (same as the table check)', () => {
  for (const status of ['offered', 'hold', 'booked']) {
    const r = validateSlot({ ...base, status });
    assert.equal(r.ok, false, status);
    assert.equal(validateSlot({ ...base, status, label: 'W.B. Saul HS' }).ok, true, status);
  }
  assert.equal(validateSlot({ ...base, status: 'blocked' }).ok, true);
});

test('slots: travel minutes are 0 to 240 whole numbers', () => {
  for (const bad of ['-1', '241', '2.5', 'ten']) assert.equal(validateSlot({ ...base, travel_to_min: bad }).ok, false, bad);
  assert.equal(validateSlot({ ...base, travel_to_min: '0', arrive_early_min: '240' }).ok, true);
});

const S = (id: string, starts_at: string, ends_at: string, o: Partial<SlotLike> = {}): SlotLike => ({
  id, slot_date: '2026-12-17', starts_at, ends_at, status: 'booked', staff: ['Jay'],
  arrive_early_min: null, travel_to_min: null, travel_from_min: null, ...o,
});

test('slots: block counts arrive early and travel', () => {
  const b = slotBlock(S('a', '13:00', '13:50', { arrive_early_min: 10, travel_to_min: 30, travel_from_min: 20 }));
  assert.deepEqual(b, { from: 13 * 60 - 40, to: 13 * 60 + 70, travelUnset: false });
  assert.equal(slotBlock(S('a', '13:00', '13:50')).travelUnset, true);
});

test('slots: clash only when travel makes the blocks overlap', () => {
  const workshop = S('a', '13:00', '14:00');
  const saul = S('b', '14:30', '15:19');
  assert.equal(slotClashes([workshop, saul]).length, 0);
  const withTravel = S('b', '14:30', '15:19', { travel_to_min: 45 });
  const c = slotClashes([withTravel, workshop]);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0], { slot_a: 'a', slot_b: 'b', person: 'Jay', slot_date: '2026-12-17', overlap_from: '13:45', overlap_to: '14:00' });
});

test('slots: no clash across people, days, or for open and cancelled slots', () => {
  assert.equal(slotClashes([S('a', '13:00', '14:00'), S('b', '13:30', '14:30', { staff: ['Nick'] })]).length, 0);
  assert.equal(slotClashes([S('a', '13:00', '14:00'), S('b', '13:30', '14:30', { slot_date: '2026-12-18' })]).length, 0);
  assert.equal(slotClashes([S('a', '13:00', '14:00'), S('b', '13:30', '14:30', { status: 'open' })]).length, 0);
  assert.equal(slotClashes([S('a', '13:00', '14:00'), S('b', '13:30', '14:30', { status: 'cancelled' })]).length, 0);
  assert.equal(slotClashes([S('a', '13:00', '14:00', { staff: ['Jay', 'Nick'] }), S('b', '13:30', '14:30', { staff: ['Nick', 'Jay'] })]).length, 2);
});
