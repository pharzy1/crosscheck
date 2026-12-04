import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { citedSheets, citesOnPage, topRfis } from '../src/core/rfi.ts';
import { conductorAmpacity, parseAmpacityBasis } from '../src/core/electrical.ts';
import { yavapaiSet } from './real.ts';

// Real documents: Yavapai sheets M2.00, E6.00 and E7.00 with the notes that explain them (E4.01, E6.00 notes).
const a = () => analyze(yavapaiSet());

test('grouped fan coil circuits: each unit has its own 15 A fused disconnect, so no "breaker exceeds MOCP"', () => {
  const f = a().coordination.findings;
  assert.ok(!f.some((x) => x.code === 'shared_breaker_exceeds_mocp'));
  const notes = f.filter((x) => x.code === 'grouped_fused');
  assert.equal(notes.length, 10);
  assert.ok(notes.every((x) => x.severity === 'info'));
  const n = notes.find((x) => x.circuits?.[0] === 'AC3A 1-3-5')!;
  assert.equal(n.title, 'Panel AC3A circuit 1-3-5: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)');
  assert.deepEqual(n.quotes!.map((q) => `${q.where}: ${q.text}`), [
    'E6.00: 1) DISCONNECTS ARE SHOWN AS FRAME RATING / FUSE SIZE.',
    'E6.00 connection schedule column header: WIRE SIZE',
    'E7.00 AC3A 1-3-5, notes column: R',
    'E7.00 panel schedule notes: R - REUSE EXISTING CIRCUIT BREAKER FOR NEW LOAD',
    'E4.01 note D flag note: 1. UTILIZE EXISTING BRANCH CIRCUIT AS NOTED TO CONNECT POWER TO NEW HVAC EQUIPMENT.',
  ]);
  // Breaker and conductor sizes, and which segment the wire size describes: the sheets don't say.
  assert.match(n.detail, /Breaker: 40 A, 3-pole \(E7\.00\)\. Conductors: the panel schedule gives none; E6\.00 gives 3#12, 1#12 GND\./);
  assert.match(n.detail, /Which segment that size describes can't be told from the sheets/);
});

test('reused branch circuits: one RFI asking whether the existing conductors are adequate, with no NEC citation', () => {
  const f = a().coordination.findings.filter((x) => x.code === 'reused_branch_circuit');
  assert.equal(f.length, 1);
  const r = f[0]!;
  assert.equal(r.title, "Ten new HVAC loads reuse existing branch circuits whose conductor size and condition aren't shown");
  assert.deepEqual(r.circuits, ['AC1A 1-3-5', 'AC1A 2-4-6', 'AC1A 9-11-13', 'AC1A 10-12-14', 'AC2A 1-3-5', 'AC2A 2-4-6', 'AC2A 9-11-13', 'AC3A 1-3-5', 'AC3A 2-4-6', 'AC3A 9-11-13']);
  assert.match(r.detail, /Confirm the existing conductors are adequate for the new loads and breakers, or whether new conductors are required\.$/);
  assert.doesNotMatch(r.detail, /\bNEC\b|240\.4/);
  // Quotes both notes and every "R" mark, each boxed on its sheet.
  const q = r.quotes!.map((x) => `${x.where}: ${x.text}`);
  assert.ok(q.includes('E7.00 panel schedule notes: R - REUSE EXISTING CIRCUIT BREAKER FOR NEW LOAD'));
  for (const s of ['E4.01', 'E4.02', 'E4.03']) assert.ok(q.includes(`${s} note D flag note: 1. UTILIZE EXISTING BRANCH CIRCUIT AS NOTED TO CONNECT POWER TO NEW HVAC EQUIPMENT.`), s);
  assert.equal(q.filter((x) => /notes column: R$/.test(x)).length, 10);
});

test('duct smoke detectors: HX-1 is in scope at 8000 CFM, so the item is an RFI again', () => {
  const r = a();
  const cell = r.cells.find((c) => c.item === 'Duct smoke detectors' && c.role === 'install')!;
  assert.equal(cell.status, 'ambiguous');
  assert.equal(cell.severity, undefined);
  assert.match(cell.why!, /^The 2,000 CFM note may apply to HX-1: M3\.11 says "VERIFY EXISTING HEAT RECOVERY UNIT \(HX-1\) MAINTAINS 8000 CFM AIR FLOW AT 1\.35 INCHES OF STATIC PRESSURE\."/);
  assert.deepEqual(cell.evidence!.map((q) => `${q.where}: ${q.text}`), [
    'E6.00 note 2: 2) PROVIDE DUCT SMOKE DETECTORS FOR ALL HVAC UNITS SUPPLYING 2,000 CFM OR MORE.',
    'M3.11: VERIFY EXISTING HEAT RECOVERY UNIT (HX-1) MAINTAINS 8000 CFM AIR FLOW AT 1.35 INCHES OF STATIC PRESSURE.',
    'MD1.11 note 2: 2. EXISTING HEAT RECOVERY UNIT (HX-1) TO REMAIN.',
    'MD1.11 note 2: REMOVE SUPPLY FAN AND MOTOR STATER FROM WITHIN.',
    'M3.11: 1. PROVIDE 7.5 HP NEMA PREMIUM EFFECIENCY MOTOR, CLASS F INSULATION.',
    'M3.11: PROVIDE WITH ABB ACH580 VFD.',
    'M3.11: REPLACE AIR FILTER WITH MERV 13 FILTER.',
    'M3.11 plan tag: (E)HX-1 VFD-1',
    'E4.11 plan tag: (E)HX-1',
  ]);
  assert.ok(r.rfis.some((x) => x.subject.startsWith('Duct smoke detectors: ambiguous, both trades may price it (install); the 2,000 CFM note may apply to HX-1')));
});

test('one issue, one RFI, ranked: pricing first, then responsibility, then bookkeeping', () => {
  const rfis = a().rfis;
  assert.deepEqual(
    rfis.map((r) => `${r.tier} ${r.subject}`),
    [
      '1 CU-D electrical data differs between M2.00 and E6.00 (both chassis)',
      '1 FC-E-7 / FC-D-8: likely one unit under 2 tags (4 findings across M2.00, E7.00, E6.00)',
      '1 BCC-F-4 / BCC-D-5: likely one unit under 2 tags (3 findings across M2.00, E7.00, E6.00)',
      '1 VFD-1: circuit not identified on the panel schedules (2 findings across M2.00, E7.00)',
      "1 Ten new HVAC loads reuse existing branch circuits whose conductor size and condition aren't shown",
      '2 Duct smoke detectors: ambiguous, both trades may price it (install); the 2,000 CFM note may apply to HX-1; fire alarm contractor named, scope not defined',
      '2 Smoke detectors testing: responsibility not assigned (candidate RFI)',
      '2 VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)',
      '3 BCC-D-2: tag written differently on the panel schedule',
    ],
  );
  // Every document an RFI cites can be opened at a box on that sheet.
  const sheets = (i: number) => [...new Set(rfis[i]!.cites.map((c) => c.sheet))];
  assert.deepEqual(sheets(0), ['M2.00', 'E6.00', 'E7.00']);
  assert.deepEqual(sheets(1), ['M2.00', 'E6.00', 'E7.00']);
  // CU-D: each chassis on both sheets, and the panel breakers.
  assert.match(rfis[0]!.question, /^CU-D1: M2\.00 MCA 66 A \/ MOCP 110 A; E6\.00 MCA 70 A \/ MOCP 110 A; E7\.00 DPRA circuit 8: 110 A breaker\. CU-D2: M2\.00 MCA 60 A \/ MOCP 100 A; E6\.00 MCA 70 A \/ MOCP 110 A; E7\.00 DPRA circuit 9: 110 A breaker\./);
  assert.equal(rfis[0]!.stake, 'The electrical design and the equipment schedule may describe different units, so confirm which unit is being purchased before ordering it and sizing its circuits.');
  // "View on the drawing · M2.00" boxes both chassis' MCA and MOCP cells, at the positions read from the sheet; E6.00 the same.
  const cells = (sheet: string) => citesOnPage(rfis[0]!, citedSheets(rfis[0]!).find((c) => c.sheet === sheet)!).filter((c) => !c.row);
  assert.deepEqual(cells('M2.00').map((c) => c.text), ['CU-D1 MCA 66', 'CU-D1 MOCP 110', 'CU-D2 MCA 60', 'CU-D2 MOCP 100']);
  assert.equal(new Set(cells('M2.00').map((c) => Math.round(c.box.x0))).size, 4);
  assert.deepEqual(cells('E6.00').map((c) => c.text), ['CU-D1 MCA 70.0', 'CU-D1 MOCP 110 A', 'CU-D2 MCA 70.0', 'CU-D2 MOCP 110 A']);
  // Top findings: five, with the responsibility item next to the schedule findings.
  assert.deepEqual(topRfis(rfis).map((r) => r.number), ['RFI-001', 'RFI-002', 'RFI-003', 'RFI-004', 'RFI-006']);
  assert.ok(rfis.every((r) => r.stake.length > 0 && !/\$/.test(r.stake)));
});

describe('rule tests (hand-written values)', () => {
  test("the set's ampacity basis is read from its own words and applied by size", () => {
    const basis = parseAmpacityBasis('APPLIED AT 60° C AMPACITIES FOR SIZES UP TO #1 AWG, AND 75° C, AMPACITIES FOR SIZES LARGER THAN #1.');
    assert.deepEqual(basis, { low: 60, upTo: '#1', high: 75 });
    assert.deepEqual(conductorAmpacity('#12', basis), { amps: 20, column: 60 });
    assert.deepEqual(conductorAmpacity('#1', basis), { amps: 110, column: 60 });
    assert.deepEqual(conductorAmpacity('1/0', basis), { amps: 150, column: 75 });
    assert.deepEqual(conductorAmpacity('#12', null), { amps: 25, column: 75 });
  });
});
