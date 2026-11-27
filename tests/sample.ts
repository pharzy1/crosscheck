import { readFileSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import { parseCsv } from '../src/core/csv.ts';
import type { Truth } from '../src/core/evaluate.ts';

export const sampleText = (f: string) => readFileSync(new URL(`../public/samples/${f}`, import.meta.url), 'utf8');

export const sampleSet = () => ({
  mechanical: parseCsv(sampleText('mechanical-schedule.csv')),
  panels: parseCsv(sampleText('panel-schedules.csv')),
  specs: sampleText('specs.txt'),
});

export const sampleAnalysis = () => analyze(sampleSet());
export const truth = () => JSON.parse(sampleText('truth.json')) as Truth;

export const addendumSet = () => ({
  mechanical: parseCsv(sampleText('addendum-1/mechanical-schedule.csv')),
  panels: parseCsv(sampleText('addendum-1/panel-schedules.csv')),
  specs: sampleText('addendum-1/specs.txt'),
});
