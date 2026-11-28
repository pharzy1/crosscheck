import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractResponsibilities, readSpecs, titleCase } from '../src/core/specs.ts';
import { delcastleSpecPages } from './real.ts';

// Real spec book pages: Delcastle Technical High School HVAC renovations (Delaware), Section 23 09 51.
test('reads section, page and paragraph from real spec pages', () => {
  const s = readSpecs(delcastleSpecPages());
  const claim = s.find((x) => x.text.startsWith('Controlled Equipment Power Wiring'))!;
  assert.equal(claim.section, '23 09 51');
  assert.equal(claim.page, '223');
  assert.equal(claim.sectionDivision, '23');
});

test("finds the real responsibility claim, and nothing it can't support", () => {
  const { claims, unclear } = extractResponsibilities(readSpecs(delcastleSpecPages()));
  assert.deepEqual(
    claims.map((c) => [c.item, c.role, c.party, c.phrase]),
    [
      ['Power wiring to controlled equipment', 'furnish', '26', 'furnished and installed under Division 26'],
      ['Power wiring to controlled equipment', 'install', '26', 'furnished and installed under Division 26'],
    ],
  );
  // "Low voltage control wiring shall be minimum 16-gauge..." is a product rule, not a responsibility question.
  assert.deepEqual(unclear, []);
});

test('keeps acronyms in real section titles', () => {
  assert.equal(titleCase('BAS BASIC MATERIALS, INTERFACE DEVICES, AND SENSORS'), 'BAS Basic Materials, Interface Devices, and Sensors');
});
