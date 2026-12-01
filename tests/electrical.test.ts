import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ampacity, checkBreaker, checkSupply, parseSystem, phaseConductor } from '../src/core/electrical.ts';

// Rule tests: hand-written values exercising the electrical rules, not taken from a real document.
describe('rule tests (hand-written values)', () => {
const W480 = parseSystem('480Y/277V 3PH 4W')!;
const W208 = parseSystem('208Y/120V 3PH 4W')!;

test('reads panel systems', () => {
  assert.deepEqual(W480, { lineToLine: 480, lineToNeutral: 277, phases: 3 });
  assert.deepEqual(parseSystem('240/120V 1PH 3W'), { lineToLine: 240, lineToNeutral: 120, phases: 1 });
  assert.equal(parseSystem('see riser'), null);
});

test('reads the phase conductor from wire callouts', () => {
  assert.equal(phaseConductor('3#8, #10G'), '#8');
  assert.equal(phaseConductor('4#4/0, #4G'), '4/0');
  assert.equal(phaseConductor('3-250 kcmil, #4G'), '250');
  assert.equal(phaseConductor('2#12, #12G'), '#12');
  assert.equal(phaseConductor('per riser'), null);
  assert.equal(ampacity('#10'), 35);
  assert.equal(ampacity('#7'), null);
});

test('nameplate 460 V runs on 480 V, 115 V on 120 V, 208/230 V on 208 V', () => {
  assert.equal(checkSupply('460', 3, W480, 3).voltageOk, true);
  assert.equal(checkSupply('115', 1, W208, 1).voltageOk, true);
  assert.equal(checkSupply('208/230', 1, W208, 2).voltageOk, true);
  assert.equal(checkSupply('277', 1, W480, 1).voltageOk, true);
});

test('wrong voltage and wrong phase are caught', () => {
  const twoPole = checkSupply('115', 1, W208, 2);
  assert.equal(twoPole.voltageOk, false);
  assert.equal(twoPole.deliveredVolts, 208);
  assert.equal(checkSupply('460', 3, W208, 3).voltageOk, false);
  assert.equal(checkSupply('208', 3, W208, 2).phaseOk, false);
});

test('a 230 V-only unit on 208 V is marginal, not wrong', () => {
  const r = checkSupply('230', 1, W208, 2);
  assert.equal(r.voltageOk, true);
  assert.equal(r.marginal, true);
});

test('breaker must sit between MCA and MOCP', () => {
  assert.equal(checkBreaker(50, 38.5, 50), 'ok');
  assert.equal(checkBreaker(60, 38.5, 50), 'exceeds_mocp');
  assert.equal(checkBreaker(15, 18, 25), 'below_mca');
});
});
