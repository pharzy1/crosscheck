import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { evaluate } from '../src/core/evaluate.ts';
import { extractSchedules, specTextFrom, toLines, type Word } from '../src/core/pdfTables.ts';
import { truth } from './sample.ts';

// Word positions exported from the sample PDFs in public/samples (drawing sheets printed from
// scripts/make-sample-pdfs.ts). In the browser the same words come from pdf.js.
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Word[];

test('reads every schedule on the sample drawing set', () => {
  const x = extractSchedules(fixture('sample-drawings.words.json'));
  assert.deepEqual(
    x.tables.map((t) => `${t.sheet} ${t.title} ${t.rows}`),
    ['M-601 Mechanical Equipment 23', 'E-601 Panel MDP 4', 'E-602 Panel H1 12', 'E-602 Panel H2 4', 'E-603 Panel L1 9', 'E-603 Panel L2 4'],
  );
  const rtu3 = x.mechanical.find((r) => r[0] === 'RTU-3')!;
  assert.deepEqual(rtu3.slice(3, 7), ['460', '3', '38.5', '50']);
  const cu1 = x.panels.find((r) => r[4] === 'CU-1')!;
  assert.deepEqual([cu1[0], cu1[3], cu1[5], cu1[6], cu1[7]], ['L2', '1-3-5', '50', '3', '3#10, #10G']);
});

test('drawings and spec book read from PDF give the same answers as the hand labels', () => {
  const x = extractSchedules(fixture('sample-drawings.words.json'));
  const specs = specTextFrom(fixture('sample-specs.words.json'));
  const a = analyze({ mechanical: x.mechanical, panels: x.panels, specs });
  const r = evaluate(a.coordination.findings, a.cells, a.unclear, truth());
  assert.deepEqual(r.mistakes, []);
  assert.equal(a.rfis.length, 11);
});

test('every row keeps where it came from, down to the value', () => {
  const x = extractSchedules(fixture('sample-drawings.words.json'));
  const eq = x.provenance['eq:RTU-3']!;
  assert.equal(eq.sheet, 'M-601');
  assert.equal(eq.page, 1);
  assert.ok(eq.fields.MOCP && eq.fields.MOCP.x0 > eq.row.x0 && eq.fields.MOCP.x1 < eq.row.x1);
  const ck = x.provenance['ckt:H1:7-9-11']!;
  assert.equal(ck.sheet, 'E-602');
  assert.ok(ck.fields.Breaker);
});

test('spec pages keep their printed page numbers and paragraphs rejoin across line breaks', () => {
  const specs = specTextFrom(fixture('sample-specs.words.json'));
  assert.match(specs, /^--- page 211 ---$/m);
  assert.match(specs, /--- page 642 ---/);
});

// Small hand-built sheets for layouts the sample doesn't use.
function sheet(rows: [number, string[]][], page = 1, size = 8): Word[] {
  const out: Word[] = [];
  for (const [top, cells] of rows) {
    let x = 20;
    for (const cell of cells) {
      for (const t of cell.split(' ')) {
        if (!t) continue;
        const w = t.length * size * 0.55;
        out.push({ text: t, x0: x, x1: x + w, top, bottom: top + size, page });
        x += w + size * 0.3;
      }
      x = Math.ceil((x + 30) / 60) * 60; // next column
    }
  }
  // Title block sheet number in the bottom-right corner.
  out.push({ text: 'M-1', x0: 1100, x1: 1130, top: 760, bottom: 780, page });
  return out;
}

test('splits per-chassis MCA/MOCP into one row per chassis, as the panel feeds them', () => {
  const words = sheet([
    [40, ['CONDENSING UNIT SCHEDULE']],
    [60, ['EQUIP.', 'MCA', 'MOCP', 'MCA', 'MOCP', 'V/PH/HZ']],
    [74, ['CU-A', '66 A', '110 A', '60 A', '100 A', '208/3/60']],
  ]);
  const x = extractSchedules(words);
  assert.deepEqual(
    x.mechanical.slice(1).map((r) => [r[0], r[5], r[6], r[3], r[4]]),
    [
      ['CU-A1', '66', '110', '208', '3'],
      ['CU-A2', '60', '100', '208', '3'],
    ],
  );
});

test('reads two-sided panelboard schedules: odd circuits left, even right', () => {
  // Columns as drawn: ckt, item, status, trip, poles | loads | poles, trip, status, item, ckt.
  const X = { ckt: 20, item: 40, st: 200, trip: 225, poles: 265, la: 300, lb: 360, poles2: 420, trip2: 440, st2: 480, item2: 500, ckt2: 660 };
  const put = (top: number, cells: [number, string][]): Word[] =>
    cells.flatMap(([x0, text]) => {
      let x = x0;
      return text.split(' ').map((t) => {
        const w = { text: t, x0: x, x1: x + t.length * 4.4, top, bottom: top + 8, page: 1 };
        x = w.x1 + 2.4;
        return w;
      });
    });
  const words = [
    ...put(20, [[300, 'EXISTING PANEL AC1A SCHEDULE']]),
    ...put(34, [[20, 'VOLTAGE: 120/208 Wye 3-PH, 4-WIRE'], [400, 'LOCATION: ELEC']]),
    ...put(50, [[X.ckt, '#'], [X.item, 'ITEM'], [X.st, 'E'], [X.trip, 'S'], [X.poles, 'E'], [X.la, 'A'], [X.lb, 'B'], [X.poles2, 'E'], [X.trip2, 'S'], [X.st2, 'E'], [X.item2, 'ITEM'], [X.ckt2, '#']]),
    ...put(64, [[X.ckt, '1'], [X.item, 'FC-D-6, FC-D-7'], [X.st, 'R'], [X.trip, '40 A'], [X.poles, '3'], [X.la, '2306 VA'], [X.lb, '1729 VA'], [X.poles2, '3'], [X.trip2, '40 A'], [X.st2, 'R'], [X.item2, 'FC-D-5'], [X.ckt2, '2']]),
    ...put(78, [[X.ckt, '3'], [X.item, '--'], [X.st, '--'], [X.trip, '--'], [X.poles, '--'], [X.la, '2306 VA'], [X.lb, '1729 VA'], [X.poles2, '--'], [X.trip2, '--'], [X.st2, '--'], [X.item2, '--'], [X.ckt2, '4']]),
    ...put(92, [[X.ckt, '7'], [X.item, 'SHUNT TRIP RELAY'], [X.st, 'E'], [X.trip, '40 A'], [X.poles, '1'], [X.la, '0 VA'], [X.lb, '0 VA'], [X.poles2, '2'], [X.trip2, '20 A'], [X.st2, 'N'], [X.item2, 'BCC-D-3, BCC-D--2'], [X.ckt2, '8']]),
  ];
  const x = extractSchedules(words);
  assert.deepEqual(
    x.panels.slice(1).map((r) => [r[0], r[2], r[3], r[4], r[5], r[6]]),
    [
      ['AC1A', '120/208 Wye 3-PH, 4-WIRE', '1-3-5', 'FC-D-6, FC-D-7', '40', '3'],
      ['AC1A', '120/208 Wye 3-PH, 4-WIRE', '2-4-6', 'FC-D-5', '40', '3'],
      ['AC1A', '120/208 Wye 3-PH, 4-WIRE', '7', 'SHUNT TRIP RELAY', '40', '1'],
      ['AC1A', '120/208 Wye 3-PH, 4-WIRE', '8-10', 'BCC-D-3, BCC-D--2', '20', '2'],
    ],
  );
});

test('rejoins text that a PDF stores one character at a time', () => {
  const chars = 'FC-A-1'.split('').map((c, i) => ({ text: c, x0: 10 + i * 5, x1: 15 + i * 5, top: 10, bottom: 19, page: 1 }));
  const [line] = toLines(chars);
  assert.deepEqual(
    line!.words.map((w) => w.text),
    ['FC-A-1'],
  );
});

test('a page with no text is reported as a scan, not silently skipped', () => {
  const x = extractSchedules([], 3);
  assert.deepEqual(x.imageOnlyPages, [1, 2, 3]);
  assert.equal(x.tables.length, 0);
});
