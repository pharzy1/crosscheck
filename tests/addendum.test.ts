import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { diffAnalyses } from '../src/core/diff.ts';
import { addendumSet, sampleAnalysis } from './sample.ts';

const d = () => diffAnalyses(sampleAnalysis(), analyze(addendumSet()));
const keys = (fs: { tag: string; code: string }[]) => fs.map((f) => `${f.tag} ${f.code}`).sort();

test('sorts problems into resolved, still open and new', () => {
  const x = d();
  assert.deepEqual(keys(x.resolved), ['CU-1 conductor_undersized', 'ERV-1 breaker_below_mca', 'RTU-3 breaker_exceeds_mocp', 'RTU-5 orphan_circuit', 'UH-2 unfed_equipment']);
  assert.deepEqual(keys(x.open), ['EF-1 tag_variant', 'EF-4 voltage_mismatch', 'P-2 voltage_mismatch']);
  assert.deepEqual(keys(x.introduced), ['CU-2 breaker_below_mca']);
});

test('lists the schedule values that moved', () => {
  const ch = d().fieldChanges.map((c) => `${c.tag} ${c.field} ${c.before}→${c.after}`);
  assert.ok(ch.includes('RTU-3 Breaker 60 A→50 A'));
  assert.ok(ch.includes('CU-2 MCA 28.4→46'));
  assert.ok(ch.includes('UH-2 Row not shown→added'));
});

test('catches scope that was fixed and scope that broke', () => {
  const sc = d().scopeChanges.map((c) => `${c.item}/${c.role}: ${c.before}→${c.after}`);
  assert.ok(sc.includes('Disconnect switches/furnish: gap→consistent'));
  assert.ok(sc.includes('Duct smoke detectors/install: consistent→gap'));
});

test('closes RFIs that no longer apply and opens new ones', () => {
  const x = d();
  assert.ok(x.rfisClosed.some((r) => r.subject.startsWith('Disconnect switches')));
  assert.deepEqual(
    x.rfisNew.map((r) => r.subject),
    ['CU-2: breaker smaller than nameplate MCA'],
  );
});

test('an unchanged set has no changes', () => {
  const a = sampleAnalysis();
  const x = diffAnalyses(a, sampleAnalysis());
  assert.equal(x.resolved.length + x.introduced.length + x.fieldChanges.length + x.scopeChanges.length, 0);
});
