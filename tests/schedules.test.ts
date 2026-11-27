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

test('a blank MCA is unknown, not zero', () => {
  const rows = parseCsv('Tag,Volts,Phase,MCA,MOCP\nBCC-A-1,208,1,,\n');
  const [e] = parseMechanicalSchedule(rows);
  assert.equal(e!.mca, null);
  assert.equal(e!.mocp, null);
});

test('missing columns say which ones', () => {
  assert.throws(() => parsePanelSchedules(parseCsv('Panel,Circuit\nL1,1\n')), /needs columns for panel, system/);
});

test('reads breaker cells written "40A" or "40/3", and tags written with a space', async () => {
  const { analyze } = await import('../src/core/analyze.ts');
  const a = analyze({
    mechanical: [['Tag', 'Volts', 'Phase', 'MCA', 'MOCP'], ['EF-3-01', '460', '3', '12', '20'], ['RTU-1', '460', '3', '30', '40']],
    panels: [
      ['Panel', 'System', 'Circuit', 'Description', 'Breaker', 'Poles', 'Wire'],
      ['H3', '480/277V, 3Ø, 4W', '1-3-5', 'EF 3-01 VFD', '20/3', '3', '3-#12 & 1-#12G'],
      ['RH1', '480Y/277 V 3PH', '1-3-5', 'RTU-1', '40A', '3', '3 #8, 1 #10 G'],
      ['H3', '480/277V, 3Ø, 4W', '7', 'LTG 2 EAST', '20', '1', '#12, #12G'],
    ],
    specs: '',
  });
  assert.deepEqual(
    a.coordination.findings.map((f) => `${f.tag} ${f.code}`),
    ['EF-3-01 tag_variant'],
  );
});
