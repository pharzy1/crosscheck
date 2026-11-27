import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateReading, type ResolveRequest } from '../src/llm/suggestion.ts';

const req: ResolveRequest = {
  item: 'Motor starters',
  section: '26 05 00',
  sectionDivision: '26',
  sentence: 'Motor starters shall be furnished by Division 23 and installed by this Division.',
};

test('accepts a reading whose quotes are in the sentence', () => {
  const r = validateReading(
    { claims: [{ role: 'furnish', party: '23', quote: 'furnished by Division 23' }, { role: 'install', party: '26', quote: 'installed by this Division' }], undetermined: false, rationale: 'Stated.' },
    req,
  );
  assert.equal(r.status, 'read');
});

test('rejects a reading that invents a quote', () => {
  const r = validateReading({ claims: [{ role: 'wire', party: '26', quote: 'wired by Division 26' }], undetermined: false, rationale: '' }, req);
  assert.equal(r.status, 'rejected');
});

test('undetermined stays undetermined, and malformed answers are rejected', () => {
  assert.equal(validateReading({ claims: [], undetermined: true, rationale: 'Only says coordinate.' }, req).status, 'undetermined');
  assert.equal(validateReading({ nope: 1 }, req).status, 'rejected');
});
