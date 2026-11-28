import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { extractSchedules } from '../src/core/pdfTables.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules } from '../src/core/schedules.ts';
import { yavapaiLabels, yavapaiWords } from './real.ts';

// Real drawings: Yavapai County HVAC Upgrades, Fair Street, sheets M2.00 and E7.00.
const read = () => extractSchedules(yavapaiWords(), 39);

test('finds every schedule on the real sheets', () => {
  assert.deepEqual(
    read().tables.map((t) => `${t.sheet} ${t.title} ${t.rows}`),
    [
      'M2.00 Variable Refrigerant Flow Fan Coil 43',
      'M2.00 Variable Refrigerant Flow Condensing Unit 14',
      'M2.00 Branch Circuit Controller 14',
      'M2.00 Variable Frequency Drive 1',
      'E7.00 Panel DPRA 19',
      'E7.00 Panel AC1A 24',
      'E7.00 Panel AC2A 25',
      'E7.00 Panel AC3A 20',
    ],
  );
});

test('every unit read from the PDF matches the hand transcription', () => {
  const truth = parseMechanicalSchedule(yavapaiLabels().mechanical);
  const got = new Map(parseMechanicalSchedule(read().mechanical).map((e) => [canonicalTag(e.tag), e]));
  for (const t of truth) {
    const g = got.get(canonicalTag(t.tag));
    assert.ok(g, `missing ${t.tag}`);
    assert.deepEqual([g.voltsText, g.phase, g.mca, g.mocp], [t.voltsText, t.phase, t.mca, t.mocp], t.tag);
  }
  assert.equal(got.size, truth.length);
});

test('every equipment circuit read from the PDF matches the hand transcription', () => {
  const truth = parsePanelSchedules(yavapaiLabels().panels).filter((c) => c.tags.length > 0);
  const got = parsePanelSchedules(read().panels);
  for (const t of truth) {
    const g = got.find((c) => c.panel === t.panel && c.tags.map(canonicalTag).join() === t.tags.map(canonicalTag).join());
    assert.ok(g, `missing ${t.panel} ${t.description}`);
    assert.deepEqual([g.breaker, g.poles], [t.breaker, t.poles], `${t.panel} ${t.description}`);
  }
});

test('reading the PDF and reading the hand transcription give the same findings', () => {
  const fk = (f: { tag: string; code: string }) => `${canonicalTag(f.tag)} ${f.code}`;
  const fromPdf = analyze({ ...read(), specs: '' }).coordination.findings.map(fk);
  const fromLabels = analyze({ ...yavapaiLabels(), specs: '' }).coordination.findings.map(fk);
  assert.deepEqual(fromPdf, fromLabels);
  assert.deepEqual(fromPdf, [
    'CU-D2 breaker_exceeds_mocp',
    'FC-E-7 unfed_equipment',
    'BCC-F-4 unfed_equipment',
    'FC-A-3 shared_breaker_exceeds_mocp',
    'FC-D-8 orphan_circuit',
    'BCC-D-5 orphan_circuit',
    'VFD-1 possible_match',
    'BCC-D-2 tag_variant',
  ]);
});

test('the conflicts read the way an estimator would check them', () => {
  const f = analyze({ ...read(), specs: '' }).coordination.findings;
  const by = (tag: string) => f.find((x) => canonicalTag(x.tag) === tag)!;
  assert.match(by('CU-D2').title, /110 A exceeds its 100 A MOCP/);
  // One question for the ten reused 40 A breakers, not ten findings.
  assert.match(by('FC-A-3').title, /^10 circuits: one 40 A breaker each feeds several units rated 15 A MOCP/);
  // A scheduled unit with no circuit and an unscheduled circuit of the same type are paired.
  assert.match(by('FC-D-8').detail, /may be FC-E-7 under the wrong tag/);
  assert.match(by('BCC-D-5').detail, /may be BCC-F-4 under the wrong tag/);
  assert.match(by('VFD-1').title, /DPRA circuit 20 "HEAT EXCHANGER EXHAUST\/SUPPLY FANS"/);
});

test('every row keeps the sheet and the box it came from', () => {
  const x = read();
  const eq = x.provenance['eq:CU-D2']!;
  assert.equal(eq.sheet, 'M2.00');
  assert.ok(eq.fields.MOCP && eq.fields.MOCP.x0 > eq.row.x0);
  const ck = x.provenance['ckt:DPRA:9']!;
  assert.equal(ck.sheet, 'E7.00');
  assert.ok(ck.fields.Breaker);
});

test('rows stored one character at a time are read (FC-A-1 and FC-A-2 on M2.00)', () => {
  const tags = read().mechanical.map((r) => r[0]);
  assert.ok(tags.includes('FC-A-1') && tags.includes('FC-A-2'));
});

test('a page with no text layer is reported as a scan', () => {
  assert.deepEqual(extractSchedules([], 2).imageOnlyPages, [1, 2]);
});
