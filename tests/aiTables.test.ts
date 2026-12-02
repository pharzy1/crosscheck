import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circuitColumn, circuitStep, pagePrompt, pageWordList, schedulePages, verifyReading, type CircuitReading, type EquipmentReading } from '../src/core/aiTables.ts';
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
  assert.deepEqual(v.incomplete, [], 'a switchboard breaker has one number whatever its poles');
  assert.equal(v.rejected.length, 1);
});

/** The CU-C row, directly above CU-D on M2.00: its chassis 2 MOCP is "110 A". */
function cuCMocp(): number[] {
  const tag = id(m200, 'CU-C');
  const row = m200.filter((w) => Math.abs(w.top - m200[tag]!.top) < 3);
  const at = (t: string, nth = 0) => m200.indexOf(row.filter((w) => w.text === t)[nth]!);
  return [at('110', 1), at('A', 3)];
}

test('rejects a row whose MOCP comes from the neighbouring row', () => {
  const v = verifyReading({ equipment: [{ ...cuD(), mocp: cuCMocp() }], circuits: [] }, m200, 4, 'M2.00');
  assert.equal(v.mechanical.length, 0);
  assert.match(v.rejected[0]!.reason, /^row: mocp "110 A" is not on the same line as tag "CU-D"/);
});

test('rejects a row whose MCA and MOCP are swapped', () => {
  const r = cuD();
  const v = verifyReading({ equipment: [{ ...r, mca: r.mocp, mocp: r.mca }], circuits: [] }, m200, 4, 'M2.00');
  assert.equal(v.mechanical.length, 0);
  assert.match(v.rejected[0]!.reason, /^column: mca "100 A" sits under a MOCP header, not MCA/);
});

test('checks two-sided panelboard columns against headers set one letter per line', () => {
  // AC3A circuit 1-3-5: "40 A" under the vertical "AMPS", "3" under "POLE", on the circuit's own line.
  const row = e700.filter((w) => Math.abs(w.top - e700[id(e700, 'FC-A-3,')]!.top) < 3 && w.x1 < 900);
  const at = (t: string) => e700.indexOf(row.find((w) => w.text === t)!);
  const panel = e700.indexOf(e700.find((w) => w.text === 'AC3A')!);
  const good: CircuitReading = { panel: [panel], system: [], circuit: [at('1')], description: [at('FC-A-3,'), at('FC-B-4,'), at('FC-A-2,'), at('FC-A-1')], breaker: [at('40'), at('A')], poles: [at('3')], wire: [] };
  const ok = verifyReading({ equipment: [], circuits: [good] }, e700, 35, 'E7.00');
  assert.deepEqual(ok.rejected, []);
  assert.deepEqual(ok.unverified, []);
  assert.deepEqual(ok.panels[0]!.slice(3, 7), ['1-3-5', 'FC-A-3, FC-B-4, FC-A-2, FC-A-1', '40', '3']);
  // Breaker and poles swapped: the poles "3" sits under POLE, not AMPS.
  const bad = verifyReading({ equipment: [], circuits: [{ ...good, breaker: good.poles, poles: good.breaker }] }, e700, 35, 'E7.00');
  assert.match(bad.rejected[0]!.reason, /^column: breaker "3" sits under a POLES header, not BREAKER/);
});

/**
 * A row of panel AC1A on E7.00, cited the way the model cited it in the Yavapai run: the first circuit
 * number only. Left half: "1 FC-D-6, FC-D-7, FC-D-8, FC-E-3 R 40 A 3". Right half: "2 20 A N BCC-D-3, BCC-D--2,BCC-F-2 26".
 */
function ac1aRow(circuit: string, desc: string[], breaker: string, poles: string): CircuitReading {
  const panel = e700.indexOf(e700.find((w) => w.text === 'AC1A')!);
  const d = e700.find((w) => w.text === desc[0])!;
  const row = e700.filter((w) => Math.abs(w.top - d.top) < 2.5 && Math.abs(w.x0 - d.x0) < 300);
  const near = (t: string) => e700.indexOf(row.filter((w) => w.text === t).sort((a, b) => Math.abs(a.x0 - d.x0) - Math.abs(b.x0 - d.x0))[0]!);
  return { panel: [panel], system: [], circuit: [near(circuit)], description: desc.map(near), breaker: [near(breaker), near('A')], poles: [near(poles)], wire: [] };
}
const ac1a1 = () => ac1aRow('1', ['FC-D-6,', 'FC-D-7,', 'FC-D-8,', 'FC-E-3'], '40', '3');
const ac1a26 = () => ac1aRow('26', ['BCC-D-3,', 'BCC-D--2,BCC-F-2'], '20', '2');

test('infers the circuit-number step from the column itself: 2 on AC1A\'s left side, 1 on switchboard DPRA', () => {
  const one = e700[ac1a1().circuit[0]!]!;
  assert.equal(circuitStep(circuitColumn(one, e700)), 2);
  const nine = e700.find((w) => w.text === '9' && Math.abs(w.top - e700[id(e700, 'CU-D2')]!.top) < 3)!;
  assert.equal(circuitStep(circuitColumn(nine, e700)), 1);
});

test('completes a multi-pole circuit from the continuation lines below it', () => {
  const v = verifyReading({ equipment: [], circuits: [ac1a1(), ac1a26()] }, e700, 35, 'E7.00');
  assert.deepEqual(v.rejected, []);
  assert.deepEqual(v.incomplete, []);
  assert.deepEqual(v.panels.map((r) => r[3]), ['1-3-5', '26-28']);
});
