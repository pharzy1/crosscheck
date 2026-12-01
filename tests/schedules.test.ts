import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InputFormatError, parseCsv } from '../src/core/csv.ts';
import { parseSystem } from '../src/core/electrical.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules, tagsFromDescription } from '../src/core/schedules.ts';
import { yavapaiLabels } from './real.ts';

// Tags, panel voltages and circuit descriptions as written on real sheets (Yavapai M2.00, E7.00).
test('tags compare the way they are written on real sheets', () => {
  assert.equal(canonicalTag('FC-A-1'), 'FC-A-1');
  assert.equal(canonicalTag('CU-D2'), 'CU-D2');
  assert.equal(canonicalTag('BCC-D--2'), 'BCC-D-2');
  assert.deepEqual(tagsFromDescription('FC-D-6, FC-D-7, FC-D-8, FC-E-3'), ['FC-D-6', 'FC-D-7', 'FC-D-8', 'FC-E-3']);
  assert.deepEqual(tagsFromDescription('BCC-D-3, BCC-D--2,BCC-F-2'), ['BCC-D-3', 'BCC-D--2', 'BCC-F-2']);
  assert.deepEqual(tagsFromDescription('HEAT EXCHANGER EXHAUST/SUPPLY FANS'), []);
  assert.deepEqual(tagsFromDescription('PNLBD - P4A'), []);
  assert.deepEqual(tagsFromDescription('SHUNT TRIP RELAY'), []);
});

test('reads panel voltages written either way round', () => {
  assert.deepEqual(parseSystem('120/208 Wye 3-PH, 4-WIRE'), { lineToLine: 208, lineToNeutral: 120, phases: 3 });
  assert.deepEqual(parseSystem('120/208 Wye, 3 WIRE,4-PH'), { lineToLine: 208, lineToNeutral: 120, phases: 3 });
});

test('parses the real schedules, including units rated without MCA', () => {
  const eq = parseMechanicalSchedule(yavapaiLabels().mechanical);
  const cud2 = eq.find((e) => e.tag === 'CU-D2')!;
  assert.deepEqual([cud2.mca, cud2.mocp, cud2.phase], [60, 100, 3]);
  const bcc = eq.find((e) => e.tag === 'BCC-A-1')!;
  assert.equal(bcc.mca, null);
  const ck = parsePanelSchedules(yavapaiLabels().panels).find((c) => c.panel === 'DPRA' && c.tag === 'CU-D2')!;
  assert.deepEqual([ck.breaker, ck.poles, ck.system.lineToLine], [110, 3, 208]);
});

// Rule test: hand-written input, not from a real document.
test('rule test: missing columns say which ones', () => {
  assert.throws(() => parsePanelSchedules(parseCsv('Panel,Circuit\nAC1A,1\n')), (e: unknown) => e instanceof InputFormatError && /panel, system/.test(e.message));
});
