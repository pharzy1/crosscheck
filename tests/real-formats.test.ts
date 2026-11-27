import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { parseSystem } from '../src/core/electrical.ts';
import { canonicalTag, tagsFromDescription } from '../src/core/schedules.ts';

// Patterns taken from a real public bid set (VRF retrofit): lettered tags, grouped fan
// coils on one breaker, condensing units fed per chassis, typos, and units rated in kW only.

test('lettered tags, chassis tags and typos are tags', () => {
  assert.equal(canonicalTag('FC-A-1'), 'FC-A-1');
  assert.equal(canonicalTag('CU-A1'), 'CU-A1');
  assert.equal(canonicalTag('BCC-D--2'), 'BCC-D-2');
  assert.deepEqual(tagsFromDescription('FC-D-6, FC-D-7, FC-D-8, FC-E-3'), ['FC-D-6', 'FC-D-7', 'FC-D-8', 'FC-E-3']);
  assert.deepEqual(tagsFromDescription('BCC-D-3, BCC-D--2,BCC-F-2'), ['BCC-D-3', 'BCC-D--2', 'BCC-F-2']);
  assert.deepEqual(tagsFromDescription('RTU-1 AND CONTROLS'), ['RTU-1']);
  assert.deepEqual(tagsFromDescription('RADIANT HEATING PANELS'), []);
  assert.deepEqual(tagsFromDescription('PNLBD - P4A'), []);
});

test('120/208 and 208Y/120 are the same system', () => {
  assert.deepEqual(parseSystem('120/208 Wye 3-PH, 4-WIRE'), { lineToLine: 208, lineToNeutral: 120, phases: 3 });
  assert.deepEqual(parseSystem('208Y/120V 3PH 4W'), parseSystem('120/208 Wye 3-PH, 4-WIRE'));
});

const SYS = '120/208 Wye 3-PH 4-WIRE';
const run = () =>
  analyze({
    mechanical: [
      ['Tag', 'Description', 'Volts', 'Phase', 'MCA', 'MOCP', 'Remarks'],
      ['FC-A-1', 'VRF fan coil', '208', '3', '6', '15', ''],
      ['FC-A-2', 'VRF fan coil', '208', '3', '6', '15', ''],
      ['FC-B-1', 'VRF fan coil', '208', '3', '6', '15', ''],
      ['FC-B-2', 'VRF fan coil', '208', '3', '6', '15', ''],
      ['CU-A1', 'VRF condensing unit', '208', '3', '66', '110', 'Chassis 1 of CU-A'],
      ['CU-A2', 'VRF condensing unit', '208', '3', '60', '100', 'Chassis 2 of CU-A'],
      ['BCC-A-1', 'Branch controller', '208', '1', '', '', ''],
      ['BCC-A-2', 'Branch controller', '208', '1', '', '', ''],
      ['VFD-1', 'HX supply fan drive', '208', '3', '', '', 'Roof heat exchanger supply fan'],
    ],
    panels: [
      ['Panel', 'System', 'Circuit', 'Description', 'Breaker', 'Poles', 'Wire'],
      ['AC1', SYS, '1-3-5', 'FC-A-1, FC-A-2, FC-A-9', '40', '3', ''],
      ['AC1', SYS, '2-4-6', 'FC-B-1', '15', '3', ''],
      ['AC1', SYS, '7-9', 'BCC-A--1', '20', '2', ''],
      ['DP', SYS, '1', 'CU-A1', '110', '3', ''],
      ['DP', SYS, '2', 'CU-A2', '110', '3', ''],
      ['DP', SYS, '3', 'HEAT EXCHANGER EXHAUST/SUPPLY FANS', '60', '3', ''],
      ['DP', SYS, '4', 'SPARE', '100', '3', ''],
    ],
    specs: '',
  });

test('finds what the real bid set had wrong, and nothing else', () => {
  const got = run().coordination.findings.map((f) => `${f.tag} ${f.code}`).sort();
  assert.deepEqual(got, [
    'BCC-A-1 tag_variant',
    'BCC-A-2 unfed_equipment',
    'CU-A2 breaker_exceeds_mocp',
    'FC-A-1 shared_breaker_exceeds_mocp',
    'FC-A-9 orphan_circuit',
    'FC-B-2 unfed_equipment',
    'VFD-1 possible_match',
  ]);
});

test('a grouped circuit raises one finding, shown on every unit it feeds', () => {
  const a = run();
  const rows = a.coordination.rows.filter((r) => r.tag === 'FC-A-1' || r.tag === 'FC-A-2');
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.findings[0], rows[1]!.findings[0]);
  assert.match(rows[0]!.findings[0]!.title, /one 40 A breaker feeds 3 units rated 15 A MOCP/);
});

test('a unit with no circuit and an unscheduled circuit of the same type are paired', () => {
  const f = run().coordination.findings;
  assert.match(f.find((x) => x.tag === 'FC-A-9')!.detail, /may be FC-B-2 under the wrong tag/);
  assert.match(f.find((x) => x.tag === 'FC-B-2')!.detail, /feed FC-A-9/);
});

test('units without MCA or MOCP are still matched and voltage-checked', () => {
  const bcc = run().coordination.rows.find((r) => r.tag === 'BCC-A-1')!;
  assert.equal(bcc.circuit?.panel, 'AC1');
  assert.ok(!bcc.findings.some((f) => f.code === 'voltage_mismatch'));
});
