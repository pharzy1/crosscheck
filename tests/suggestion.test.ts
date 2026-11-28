import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateReading, type ResolveRequest } from '../src/llm/suggestion.ts';

// A real sentence from the Delcastle Technical High School spec book, Section 23 09 51, p. 223.
const req: ResolveRequest = {
  item: 'Power wiring to controlled equipment',
  section: '23 09 51',
  sectionDivision: '23',
  sentence: 'Controlled Equipment Power Wiring shall be furnished and installed under Division 26.',
};

test('accepts a reading whose quotes are in the sentence', () => {
  const r = validateReading({ claims: [{ role: 'furnish', party: '26', quote: 'furnished and installed under Division 26' }], undetermined: false, rationale: 'Stated.' }, req);
  assert.equal(r.status, 'read');
});

test('rejects a reading that invents a quote', () => {
  const r = validateReading({ claims: [{ role: 'wire', party: '23', quote: 'wired under this Division' }], undetermined: false, rationale: '' }, req);
  assert.equal(r.status, 'rejected');
});

test('undetermined stays undetermined, and malformed answers are rejected', () => {
  assert.equal(validateReading({ claims: [], undetermined: true, rationale: 'No party named.' }, req).status, 'undetermined');
  assert.equal(validateReading({ nope: 1 }, req).status, 'rejected');
});
