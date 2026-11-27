import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { evaluate } from '../src/core/evaluate.ts';
import { rfiText } from '../src/core/rfi.ts';
import { sampleAnalysis, sampleSet, truth } from './sample.ts';

test('catches every planted coordination error with no false alarms', () => {
  const a = sampleAnalysis();
  const r = evaluate(a.coordination.findings, a.cells, a.unclear, truth());
  assert.deepEqual(r.mistakes, []);
  assert.equal(r.findingsCaught, 8);
  assert.equal(r.responsibilityCorrect, 14);
  assert.equal(r.unclearCaught, 1);
});

test('every finding cites the schedule row and, when there is one, the panel circuit', () => {
  const a = sampleAnalysis();
  for (const f of a.coordination.findings) {
    assert.ok(f.evidence.length >= 1, f.id);
    if (f.code !== 'unfed_equipment' && f.code !== 'orphan_circuit') {
      assert.equal(f.evidence.length, 2, `${f.tag} ${f.code}`);
      assert.match(f.evidence[1]!.document, /Panel/);
    }
  }
  const rtu3 = a.coordination.findings.find((f) => f.tag === 'RTU-3')!;
  assert.equal(rtu3.severity, 'must-fix');
  assert.match(rtu3.title, /60 A exceeds its 50 A MOCP/);
});

test('must-fix findings come first', () => {
  const sev = sampleAnalysis().coordination.findings.map((f) => f.severity);
  assert.deepEqual(sev, [...sev].sort((a, b) => ['must-fix', 'check', 'info'].indexOf(a) - ['must-fix', 'check', 'info'].indexOf(b)));
});

test('a clean schedule raises nothing', () => {
  const a = analyze({
    mechanical: [['Tag', 'Volts', 'Phase', 'MCA', 'MOCP'], ['EF-1', '115', '1', '5.1', '15']],
    panels: [
      ['Panel', 'System', 'Circuit', 'Description', 'Breaker', 'Poles', 'Wire'],
      ['L1', '208Y/120V 3PH 4W', '1', 'EF-1', '15', '1', '2#12, #12G'],
    ],
    specs: '',
  });
  assert.deepEqual(a.coordination.findings, []);
  assert.deepEqual(a.rfis, []);
});

test('drafts one RFI per problem, each citing its sources', () => {
  const a = sampleAnalysis();
  assert.equal(a.rfis.length, 11);
  assert.deepEqual(
    a.rfis.map((r) => r.number),
    a.rfis.map((_, i) => `RFI-${String(i + 1).padStart(3, '0')}`),
  );
  const disc = a.rfis.find((r) => r.subject.startsWith('Disconnect switches'))!;
  assert.match(disc.subject, /not assigned to any division \(furnish and install\)/);
  assert.match(disc.question, /This affects 12 scheduled units/);
  assert.equal(disc.references.length, 2);
  for (const r of a.rfis) assert.ok(r.references.length > 0, r.subject);
  assert.match(rfiText(disc, 'Test project'), /^RFI-001: Disconnect switches/);
});

test('accepting a reading of an unclear sentence removes it from the RFI list', () => {
  const before = sampleAnalysis();
  const u = before.unclear[0]!;
  const after = analyze(sampleSet(), [
    { item: u.item, role: 'furnish', party: '26', sectionDivision: u.sectionDivision, qualifier: null, phrase: 'Motor starters', source: u.source },
  ]);
  assert.equal(after.unclear.length, 0);
  assert.equal(after.rfis.length, before.rfis.length - 1);
  assert.equal(after.cells.find((c) => c.item === 'Motor starters' && c.role === 'furnish')!.status, 'consistent');
});
