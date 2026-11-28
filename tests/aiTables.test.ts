import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pagePrompt, pageWordList, schedulePages, verifyReading, type CircuitReading, type EquipmentReading } from '../src/core/aiTables.ts';
import { yavapaiWords } from './real.ts';

// The verifier is what makes the AI reader safe: these tests feed it model answers, right and wrong,
// against the real word positions of Yavapai sheets M2.00 (page 4) and E7.00 (page 35).
const words = yavapaiWords();
const m200 = pageWordList(words, 4);
const e700 = pageWordList(words, 35);
const id = (pw: typeof m200, text: string, nth = 0) => pw.map((w, i) => (w.text === text ? i : -1)).filter((i) => i >= 0)[nth]!;
const empty = { chassis: null, description: [], area: [], volts: [], phase: [], mca: [], mocp: [], rating: [], disconnect: [], remarks: [], furnish: [], install: [] };

/** Word IDs of the CU-D row: tag, then chassis 2 MCA ("60 A") and MOCP ("100 A"), then volts. */
function cuD(): EquipmentReading {
  const tag = id(m200, 'CU-D');
  const row = m200.filter((w) => Math.abs(w.top - m200[tag]!.top) < 3);
  const at = (t: string, nth = 0) => m200.indexOf(row.filter((w) => w.text === t)[nth]!);
  return { ...empty, tag: [tag], chassis: 2, volts: [at('208/3/60')], mca: [at('60'), at('A', 2)], mocp: [at('100'), at('A', 3)] };
}

test('only schedule sheets are sent to the model', () => {
  assert.deepEqual(schedulePages(words, 39), [4, 35]);
  assert.match(pagePrompt(m200), /^y\d+: \d+:/);
});

test('rebuilds a correct reading from the words on the sheet', () => {
  const v = verifyReading({ equipment: [cuD()], circuits: [] }, m200, 4, 'M2.00');
  assert.deepEqual(v.rejected, []);
  assert.deepEqual(v.mechanical[0]!.slice(0, 7), ['CU-D2', '', '', '208', '3', '60', '100']);
  assert.ok(v.provenance['eq:CU-D2']!.fields.MOCP);
});

test('rejects a word ID that is not on the page', () => {
  const v = verifyReading({ equipment: [{ ...cuD(), mocp: [99999] }], circuits: [] }, m200, 4, 'M2.00');
  assert.equal(v.mechanical.length, 0);
  assert.match(v.rejected[0]!.reason, /doesn't exist/);
});

test('rejects a value stitched together from words far apart on the sheet', () => {
  const r = cuD();
  const v = verifyReading({ equipment: [{ ...r, mocp: [r.mca[0]!, id(m200, 'FC-A-3')] }], circuits: [] }, m200, 4, 'M2.00');
  assert.equal(v.mechanical.length, 0);
  assert.match(v.rejected[0]!.reason, /mocp/);
});

test('reads a real switchboard circuit and refuses one with no breaker', () => {
  const row = e700.filter((w) => Math.abs(w.top - e700[id(e700, 'CU-D2')]!.top) < 3);
  const at = (t: string, nth = 0) => e700.indexOf(row.filter((w) => w.text === t)[nth]!);
  const name = e700.indexOf(e700.find((w) => w.text === 'DPRA')!);
  const good: CircuitReading = { panel: [name], system: [], circuit: [at('9')], description: [at('CU-D2')], breaker: [at('110', 1), at('A', 1)], poles: [at('3')], wire: [] };
  const v = verifyReading({ equipment: [], circuits: [good, { ...good, breaker: [] }] }, e700, 35, 'E7.00');
  assert.deepEqual(v.panels[0]!.slice(3, 7), ['9', 'CU-D2', '110', '3']);
  assert.equal(v.rejected.length, 1);
});
