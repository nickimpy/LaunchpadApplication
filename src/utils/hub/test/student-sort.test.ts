import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSort, sortStudents, type SortableStudent } from '../student-sort.ts';

const s = (o: Partial<SortableStudent>): SortableStudent => ({
  firstName: 'A', lastName: 'Z', schoolName: 'X High', isPartner: false, graduationYear: '2027', segment: 'N', lastSignIn: null, ...o });
const names = (rows: SortableStudent[]) => rows.map((r) => r.firstName).join('');

test('sort: unknown or missing input falls back to segment, ascending', () => {
  assert.deepEqual(parseSort(undefined, undefined), { sort: 'segment', dir: 'asc' });
  assert.deepEqual(parseSort('nonsense', 'sideways'), { sort: 'segment', dir: 'asc' });
});
test('sort: last sign-in defaults to newest first, everything else A to Z', () => {
  assert.equal(parseSort('signin', undefined).dir, 'desc');
  assert.equal(parseSort('name', undefined).dir, 'asc');
  assert.equal(parseSort('name', 'desc').dir, 'desc');
});
test('sort: by name uses the last name, then the first', () => {
  const rows = [s({ firstName: 'B', lastName: 'Young' }), s({ firstName: 'C', lastName: 'Adams' }), s({ firstName: 'D', lastName: 'Adams' })];
  assert.equal(names(sortStudents(rows, 'name', 'asc')), 'CDB');
  assert.equal(names(sortStudents(rows, 'name', 'desc')), 'BDC');
});
test('sort: partners first when ascending', () => {
  const rows = [s({ firstName: 'A' }), s({ firstName: 'B', isPartner: true })];
  assert.equal(names(sortStudents(rows, 'partner', 'asc')), 'BA');
});
test('sort: segments follow the key order (R-A, R-B, S, N, HOLD, DONE)', () => {
  const rows = [s({ firstName: 'A', segment: 'DONE' }), s({ firstName: 'B', segment: 'R-A' }), s({ firstName: 'C', segment: 'N' })];
  assert.equal(names(sortStudents(rows, 'segment', 'asc')), 'BCA');
});
test('sort: never signed in stays at the bottom in both directions', () => {
  const rows = [s({ firstName: 'A' }), s({ firstName: 'B', lastSignIn: '2026-12-01T00:00:00Z' }), s({ firstName: 'C', lastSignIn: '2026-12-10T00:00:00Z' })];
  assert.equal(names(sortStudents(rows, 'signin', 'desc')), 'CBA');
  assert.equal(names(sortStudents(rows, 'signin', 'asc')), 'BCA');
});
