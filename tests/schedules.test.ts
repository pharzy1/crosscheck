import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InputFormatError, parseCsv } from '../src/core/csv.ts';
import { canonicalTag, parseMechanicalSchedule, parsePanelSchedules, tagFromDescription } from '../src/core/schedules.ts';
import { sampleSet } from './sample.ts';

test('tags compare the way field crews write them', () => {
  assert.equal(canonicalTag('EF1'), 'EF-1');
  assert.equal(canonicalTag('ef-1'), 'EF-1');
  assert.equal(canonicalTag('VAV-2-01'), 'VAV-2-01');
  assert.equal(tagFromDescription('P-1 VFD'), 'P-1');
  assert.equal(tagFromDescription('PANEL H1'), null);
  assert.equal(tagFromDescription('Receptacles room 101'), null);
});

test('parses the sample schedules', () => {
  const s = sampleSet();
  const eq = parseMechanicalSchedule(s.mechanical);
  const ck = parsePanelSchedules(s.panels);
  assert.equal(eq.length, 23);
  const rtu3 = eq.find((e) => e.tag === 'RTU-3')!;
  assert.equal(rtu3.mocp, 50);
  assert.equal(rtu3.disconnect, 'separate');
  assert.match(rtu3.source.text, /MOCP: 50/);
  const c = ck.find((x) => x.tag === 'RTU-3')!;
  assert.equal(c.breaker, 60);
  assert.equal(c.system.lineToLine, 480);
  assert.equal(c.conductor, '#6');
});

test('finds the header below title rows and accepts other column names', () => {
  const rows = parseCsv('M-601 EQUIPMENT SCHEDULE\n\nMark,Equipment,Voltage,Ph,Min Circuit Amps,Max Overcurrent\nEF-9,Exhaust fan,115,1,4.2,15\n');
  const eq = parseMechanicalSchedule(rows);
  assert.equal(eq.length, 1);
  assert.equal(eq[0]!.mca, 4.2);
});

test('blank MCA is an input error, not zero', () => {
  const rows = parseCsv('Tag,Volts,Phase,MCA,MOCP\nEF-9,115,1,,15\n');
  assert.throws(() => parseMechanicalSchedule(rows), InputFormatError);
});

test('missing columns say which ones', () => {
  assert.throws(() => parsePanelSchedules(parseCsv('Panel,Circuit\nL1,1\n')), /needs columns for panel, system/);
});
