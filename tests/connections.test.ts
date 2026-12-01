import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { findSheetText } from '../src/core/drawingNotes.ts';
import { CONN_HEADER, extractAirflow, extractConnections, extractSchedules } from '../src/core/pdfTables.ts';
import { crossCheck } from '../src/core/threeDocs.ts';
import { yavapaiConnectionLabels, yavapaiNoteWords, yavapaiWords } from './real.ts';

// Real drawings: Yavapai sheet E6.00 (p. 34, MECHANICAL EQUIPMENT CONNECTION SCHEDULE), M2.00 (p. 4) and E7.00 (p. 35).
const e6 = () => yavapaiNoteWords().filter((w) => w.page === 34);
const all = () => [...yavapaiWords(), ...e6()];

test('the layout reader finds the E6.00 connection schedule', () => {
  assert.deepEqual(extractConnections(e6(), 39).tables, [{ title: 'Mechanical Equipment Connection Schedule', sheet: 'E6.00', page: 34, rows: 71 }]);
});

test('every E6.00 row read from the PDF matches the hand transcription exactly', () => {
  const labels = yavapaiConnectionLabels();
  const got = extractConnections(e6(), 39).rows;
  const cols = labels[0]!.map((h) => CONN_HEADER.indexOf(h));
  assert.ok(cols.every((i) => i >= 0));
  assert.deepEqual(
    got.slice(1).map((r) => cols.map((i) => r[i])),
    labels.slice(1),
  );
});

test('each E6.00 value keeps its box on the sheet', () => {
  const words = e6();
  const { provenance } = extractConnections(words, 39);
  for (const [tag, field, text] of [['CU-D2', 'MCA', '70.0'], ['CU-D2', 'MOCP', '110'], ['BCC-F-4', 'Circuit', '30,32'], ['FC-A-1', 'Wire', '3#12,']] as const) {
    const b = provenance[`conn:${tag}`]!.fields[field]!;
    assert.equal(b.page, 34);
    assert.ok(words.some((w) => w.text === text && w.x0 >= b.x0 - 0.01 && w.x1 <= b.x1 + 0.01 && w.top >= b.top - 0.01 && w.bottom <= b.bottom + 0.01), `${tag} ${field}`);
  }
});

test('supply airflow comes only from the M2.00 fan coil schedule', () => {
  const a = extractAirflow(yavapaiNoteWords(), 39);
  assert.equal(a.length, 43);
  assert.deepEqual([...new Set(a.map((x) => `${x.sheet} ${x.header.text}`))], ['M2.00 SUPPLY AIRFLOW (CFM)']);
  assert.deepEqual(a.filter((x) => x.cfm !== 1190).map((x) => [x.tag, x.cfm]), [['FC-E-3', 1485], ['FC-E-4', 1485]]);
  assert.ok(a.every((x) => x.value.page === 4));
});

test('M2.00, E6.00 and E7.00 compared pair by pair: every disagreement, with both boxes', () => {
  const words = all();
  const x = extractSchedules(yavapaiWords(), 39);
  const c = extractConnections(words, 39);
  const notes = {
    disconnects: findSheetText(words, [34], /\d\)\s*DISCONNECTS\s+ARE\s+SHOWN\s+AS\s+FRAME\s+RATING\s*\/\s*FUSE\s+SIZE\./),
    conductors: findSheetText(words, [34], /[A-Z]\.\s*CONDUCTOR\s+SIZES\s+BASED\s+ON[^]*$/),
  };
  assert.deepEqual(notes.disconnects.map((q) => q.text), ['1) DISCONNECTS ARE SHOWN AS FRAME RATING / FUSE SIZE.']);
  assert.deepEqual(notes.conductors.map((q) => q.text), [
    'B. CONDUCTOR SIZES BASED ON THHN/XHHW-2, 90° C, 600V, INSULATED, COPPER WIRE APPLIED AT 60° C AMPACITIES FOR SIZES UP TO #1 AWG, AND 75° C, AMPACITIES FOR SIZES LARGER THAN #1.',
  ]);
  const found = crossCheck({ mechanical: x.mechanical, panels: x.panels, connections: c.rows, provenance: { ...x.provenance, ...c.provenance }, notes });
  assert.deepEqual(
    found.map((f) => f.title),
    [
      'CU-D1: M2.00 and E6.00 disagree on MCA',
      'CU-D2: M2.00 and E6.00 disagree on MCA and MOCP',
      'FC-D-8: on E6.00 but not on the mechanical equipment schedule',
      'FC-E-7: on M2.00 but not on E6.00',
      'VFD-1: on M2.00 but not on E6.00',
      'BCC-F-4: E6.00 puts it on AC1A 30-32, which E7.00 labels without it',
      'AC3A 26-28: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC2A 10-12: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC2A 14-16: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC2A 18-20: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC1A 26-28: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC1A 30-32: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 20 A breaker',
      'AC3A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC3A 9-11-13: E6.00 gives 5 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC2A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC3A 2-4-6: E6.00 gives 5 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC2A 9-11-13: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC2A 2-4-6: E6.00 gives 6 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC1A 10-12-14: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC1A 2-4-6: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC1A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      'AC1A 9-11-13: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker',
      "Conductors: 71 units checked against E6.00's wire sizes; none below its MCA",
    ],
  );
  // A panel breaker above E6.00's 15 A MOCP, where each unit has its own 15 A fused disconnect, is explained: a note, not a question.
  assert.deepEqual(found.slice(6, 22).map((f) => f.severity), Array(16).fill('info'));
  assert.ok(found.slice(0, 6).every((f) => f.severity === 'check'));
  // CU-D2: both documents' values, each boxed on its own sheet.
  const d2 = found[1]!;
  assert.deepEqual(d2.values.map((v) => [v.sheet, v.what, v.value, v.box?.page]), [
    ['M2.00', 'MCA', '60', 4],
    ['E6.00', 'MCA', '70', 34],
    ['M2.00', 'MOCP', '100', 4],
    ['E6.00', 'MOCP', '110', 34],
  ]);
  assert.match(d2.detail, /E7\.00, DPRA 9\) has a 110 A breaker, matching E6\.00/);
  // A breaker difference quotes the schedule's own disconnect key.
  assert.deepEqual(found[12]!.quotes.map((q) => q.text), ['1) DISCONNECTS ARE SHOWN AS FRAME RATING / FUSE SIZE.']);
  // The set's own basis (E6.00 note B) is applied: 60 °C up to #1 AWG, 75 °C above. No conductor is below its MCA.
  const basis = found.at(-1)!;
  assert.equal(basis.severity, 'info');
  assert.match(basis.detail, /Ampacity follows the set's own basis \(E6\.00 note B\): 60 °C for sizes up to #1 AWG, 75 °C above \(NEC Table 310\.16, using the column the drawing set states for each size; verify against the adopted edition\)/);
  assert.match(basis.detail, /Values used: #12 20 A \(60 °C\), #1 110 A \(60 °C\), #2 95 A \(60 °C\)\. Closest: CU-A1, #1 at 110 A for a 70 A MCA\./);
  assert.deepEqual(basis.quotes.map((q) => q.where), ['E6.00 note B']);
  assert.ok(!found.some((f) => f.code === 'conductor_undersized'));
});

test('without a connection schedule, the coordination findings are the original eight', () => {
  const x = extractSchedules(yavapaiWords(), 39);
  const c = extractConnections(all(), 39);
  const without = analyze({ ...x, specs: '' });
  // Rows alone (no disconnect notes) change nothing: the fused-disconnect rule needs the schedule's own key.
  assert.equal(without.coordination.findings.length, 8);
  assert.equal(analyze({ ...x, specs: '', connections: c.rows }).cross.length, 23);
});
