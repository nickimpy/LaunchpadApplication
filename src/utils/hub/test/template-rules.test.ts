import test from 'node:test';
import assert from 'node:assert/strict';
import { insecureLinks, templateProblems, unknownTokens, validateSignature, validateTemplate } from '../template-rules.ts';

const good = {
  key: 'liftoff-intro', name: 'LiftOff intro', audience: 'partners',
  subject: 'LiftOff: paid tech apprenticeship for young adults 18 to 24',
  body: "{{Greeting}}\n\nI hope you're doing well! Apply here: https://clicksy.link/lp/sc2\n\nThank you!\n\n{{Signature}}",
  flags: 'skip-replied', attachments: '', notes: '',
};

test('templates: a clean template passes', () => {
  const r = validateTemplate(good, { isNew: true });
  assert.equal(r.ok, true);
  if (r.ok) { assert.deepEqual(r.value.flags, ['skip-replied']); assert.equal(r.value.is_active, true); }
});

test('templates: links must start with https://', () => {
  assert.deepEqual(insecureLinks('Apply: clicksy.link/lp/sc2 or http://launchpadphilly.org/apply'), ['http://launchpadphilly.org/apply', 'clicksy.link/lp/sc2']);
  assert.deepEqual(insecureLinks('Apply: https://clicksy.link/lp/sc2.'), []);
  assert.deepEqual(insecureLinks('Write to someone@launchpadphilly.org'), []);
  assert.deepEqual(insecureLinks('Visit www.launchpadphilly.org today'), ['www.launchpadphilly.org']);
  const r = validateTemplate({ ...good, body: good.body.replace('https://', '') }, { isNew: true });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.errors.body, /https:\/\//);
});

test('templates: lint catches dollar amounts, em dashes, Eastern-time wording and the subject prefix', () => {
  assert.ok(templateProblems('Hello', 'x').some((p) => /subject must start/.test(p)));
  assert.ok(templateProblems('Launchpad: hi', `Earn $15 ${String.fromCharCode(0x2014)} at 3 PM ET`).length >= 3);
  assert.deepEqual(templateProblems('liftoff: hi', 'Plain text. {{Signature}}'), []);
});

test('templates: unknown tokens are caught, known ones (any case) are fine', () => {
  assert.deepEqual(unknownTokens('{{Greeting}} {{ORG}} {{Contact First}} {{Windows}} {{Frist Name}}'), ['Frist Name']);
});

test('templates: key format only matters for a new template; signature token is required', () => {
  assert.equal(validateTemplate({ ...good, key: 'Bad Key' }, { isNew: true }).ok, false);
  assert.equal(validateTemplate({ ...good, key: '' }, { isNew: false }).ok, true);
  const r = validateTemplate({ ...good, body: 'No signature here https://launchpadphilly.org/apply' }, { isNew: true });
  assert.equal(r.ok, false);
});

test('templates: flags and attachments are checked', () => {
  assert.equal(validateTemplate({ ...good, flags: 'send-now' }, { isNew: true }).ok, false);
  assert.equal(validateTemplate({ ...good, attachments: '12WUiaHuJECUk-pultbxNH39ZPp3rFzrF' }, { isNew: true }).ok, true);
  assert.equal(validateTemplate({ ...good, attachments: 'flyer.pdf' }, { isNew: true }).ok, false);
});

test('signature: plain text required, no scripts, https links only', () => {
  assert.equal(validateSignature({ text: 'Jay Williams II (they/them)\nOutreach Coordinator, Launchpad', html: '' }).ok, true);
  assert.equal(validateSignature({ text: '', html: '' }).ok, false);
  assert.equal(validateSignature({ text: 'Jay', html: '<img src="x" onerror="alert(1)">' }).ok, false);
  assert.equal(validateSignature({ text: 'Jay\nlaunchpadphilly.org/apply', html: '' }).ok, false);
  assert.equal(validateSignature({ text: 'Jay', html: '<a href="https://launchpadphilly.org">Launchpad</a>' }).ok, true);
});
