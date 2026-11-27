import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractResponsibilities, readSpecs, responsibilityMatrix, titleCase } from '../src/core/specs.ts';

const spec = (lines: string[]) => lines.join('\n');

test('reads section, page and paragraph for each sentence', () => {
  const s = readSpecs(spec(['--- page 642 ---', 'SECTION 26 28 16 - ENCLOSED SWITCHES', '1.3 COORDINATION', 'A. Disconnect switches shall be furnished under Division 23. Provide labels.']));
  assert.equal(s.length, 2);
  assert.deepEqual({ ...s[0], text: undefined }, { section: '26 28 16', sectionTitle: 'ENCLOSED SWITCHES', sectionDivision: '26', page: '642', paragraph: '1.3 A', text: undefined });
});

test('this Division means the section’s own division', () => {
  const { claims } = extractResponsibilities(readSpecs(spec(['SECTION 23 05 13 - MOTORS', 'A. Variable frequency drives shall be furnished, installed and wired under this Division.'])));
  assert.deepEqual(
    claims.map((c) => [c.item, c.role, c.party]),
    [
      ['Variable frequency drives', 'furnish', '23'],
      ['Variable frequency drives', 'install', '23'],
      ['Variable frequency drives', 'wire', '23'],
    ],
  );
  assert.equal(claims[0]!.phrase, 'furnished, installed and wired under this Division');
});

test('two sections each handing the item to the other is a gap', () => {
  const { claims } = extractResponsibilities(
    readSpecs(
      spec([
        'SECTION 23 05 13 - MOTORS',
        'A. Disconnect switches shall be furnished by Division 26.',
        'SECTION 26 28 16 - SWITCHES',
        'A. Disconnect switches shall be furnished by Division 23.',
      ]),
    ),
  );
  const [cell] = responsibilityMatrix(claims);
  assert.equal(cell!.status, 'gap');
});

test('two sections each taking the item on is an overlap', () => {
  const { claims } = extractResponsibilities(
    readSpecs(spec(['SECTION 23 05 13 - MOTORS', 'A. VFDs shall be installed under this Division.', 'SECTION 26 29 23 - VFDS', 'A. VFDs shall be installed under this Division.'])),
  );
  assert.equal(responsibilityMatrix(claims)[0]!.status, 'overlap');
});

test('“coordinate” without a party is unclear; a product requirement is not', () => {
  const { claims, unclear } = extractResponsibilities(
    readSpecs(
      spec([
        'SECTION 26 05 00 - COMMON WORK',
        'A. Motor starters shall be coordinated with the mechanical contractor as required.',
        'B. Motors used with VFDs shall be inverter-duty.',
      ]),
    ),
  );
  assert.equal(claims.length, 0);
  assert.deepEqual(
    unclear.map((u) => u.item),
    ['Motor starters'],
  );
});

test('keeps acronyms in section titles', () => {
  assert.equal(titleCase('COMMON MOTOR REQUIREMENTS FOR HVAC EQUIPMENT'), 'Common Motor Requirements for HVAC Equipment');
});
