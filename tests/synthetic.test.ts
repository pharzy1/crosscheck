import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { evaluate } from '../src/core/evaluate.ts';
import { generateProject } from '../src/core/synthetic.ts';

test('the same seed gives the same project', () => {
  assert.deepEqual(generateProject(11), generateProject(11));
});

for (const seed of [1, 7, 42, 99, 2026]) {
  test(`catches every planted error with no false alarms at scale (seed ${seed})`, () => {
    const g = generateProject(seed, 12, 4);
    assert.ok(g.units > 250);
    const a = analyze({ ...g.set, specs: '' });
    const r = evaluate(a.coordination.findings, [], [], { findings: g.truth, responsibility: [], unclear: [] });
    assert.deepEqual(r.mistakes, []);
    assert.equal(r.findingsCaught, 28);
  });
}

test('a project with nothing planted raises nothing', () => {
  const g = generateProject(5, 4, 0);
  assert.deepEqual(analyze({ ...g.set, specs: '' }).coordination.findings, []);
});
