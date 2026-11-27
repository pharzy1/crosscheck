import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scopeKey } from '../src/core/rfi.ts';
import { scopeLetter, scopeLetterText } from '../src/core/scope.ts';
import { sampleAnalysis } from './sample.ts';

const letterFor = (trade: '23' | '26' | '28', choices = {}) => {
  const a = sampleAnalysis();
  return scopeLetter(trade, a.cells, a.unclear, a.coordination.findings, a.rfis, a.equipment, choices);
};

test('electrical includes what only it is assigned and excludes the rest', () => {
  const l = letterFor('26');
  assert.ok(l.inclusions.some((x) => x.text.startsWith('Motor starters, furnished and installed')));
  assert.ok(l.exclusions.some((x) => x.text.startsWith('Control wiring, furnished and installed by Division 23')));
  assert.ok(!l.inclusions.some((x) => x.text.startsWith('Control wiring')));
});

test('disagreements become clarifications that cite the RFI and default to include', () => {
  const l = letterFor('26');
  const disc = l.clarifications.find((x) => x.text.startsWith('Disconnect switches'))!;
  assert.equal(disc.rfi, 'RFI-001');
  assert.deepEqual(disc.choice, { key: scopeKey('Disconnect switches', 'gap'), value: 'include' });
  assert.match(disc.text, /12 scheduled units/);
  const vfd = l.clarifications.find((x) => x.text.startsWith('Variable frequency drives'))!;
  assert.equal(vfd.choice!.value, 'include');
});

test('the bidder can exclude a disputed item', () => {
  const l = letterFor('26', { [scopeKey('Disconnect switches', 'gap')]: 'exclude' });
  const disc = l.clarifications.find((x) => x.text.startsWith('Disconnect switches'))!;
  assert.equal(disc.choice!.value, 'exclude');
  assert.match(disc.text, /Our price excludes it/);
});

test('schedule conflicts go to the trade that prices them', () => {
  const elec = letterFor('26').clarifications.map((x) => x.text);
  const mech = letterFor('23').clarifications.map((x) => x.text);
  assert.ok(elec.some((t) => t.startsWith('RTU-3:')));
  assert.ok(!mech.some((t) => t.startsWith('RTU-3:')), 'a breaker size is not the mechanical bid');
  assert.ok(mech.some((t) => t.startsWith('P-2:')), 'a voltage mismatch changes the equipment order');
});

test('fire alarm sees only its own items', () => {
  const l = letterFor('28');
  const all = [...l.inclusions, ...l.exclusions, ...l.clarifications].map((x) => x.text).join('\n');
  assert.match(all, /Duct smoke detectors/);
  assert.doesNotMatch(all, /RTU-3|Disconnect switches/);
});

test('the letter text numbers every line and ends with the review note', () => {
  const text = scopeLetterText(letterFor('26'), 'Test project');
  assert.match(text, /^Scope of work: Electrical \(Division 26\)\nProject: Test project/);
  assert.match(text, /\n {2}1\. /);
  assert.match(text, /Draft for review\./);
});
