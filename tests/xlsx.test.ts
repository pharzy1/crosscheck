import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseCsv } from '../src/core/csv.ts';
import { parsePanelSchedules } from '../src/core/schedules.ts';
import { readXlsxRows, XlsxError } from '../src/core/xlsx.ts';
import { sampleText } from './sample.ts';

test('an Excel export with a title row parses the same as the CSV', async () => {
  const rows = await readXlsxRows(readFileSync(new URL('../public/samples/panel-schedules.xlsx', import.meta.url)));
  assert.match(rows[0]![0]!, /PANEL SCHEDULES/);
  const fromXlsx = parsePanelSchedules(rows).map((c) => [c.panel, c.circuit, c.tag, c.breaker, c.poles, c.conductor]);
  const fromCsv = parsePanelSchedules(parseCsv(sampleText('panel-schedules.csv'))).map((c) => [c.panel, c.circuit, c.tag, c.breaker, c.poles, c.conductor]);
  assert.deepEqual(fromXlsx, fromCsv);
});

test('rejects files that are not workbooks', async () => {
  await assert.rejects(readXlsxRows(new TextEncoder().encode('Panel,Circuit\n')), XlsxError);
});
