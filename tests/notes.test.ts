import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { noteMatrix, readDrawingNotes } from '../src/core/drawingNotes.ts';
import { yavapaiNoteWords } from './real.ts';

// Real documents: responsibility language on Yavapai sheets M0.00 (p. 2), M2.00 (p. 4),
// E0.00 (p. 24, Division 26 sheet specifications) and E6.00 (p. 34). No invented sentences.
const read = () => readDrawingNotes(yavapaiNoteWords(), 39);
const q = (c: ReturnType<typeof read>['claims'][number], label: string) => c.at!.quotes.find((x) => x.label === label)!.text;

test('reads every responsibility claim on the sheets, each quoted', () => {
  const got = read().claims.map((c) => [c.at!.page, c.item, c.role, c.party, q(c, 'item'), q(c, 'role'), q(c, 'party')]);
  assert.deepEqual(got, [
    [2, 'Duct smoke detectors', 'furnish', '26', 'DUCT SMOKE DETECTORS', 'SUPPLIED AND WIRED', 'ELECTRICAL CONTRACTOR'],
    [2, 'Duct smoke detectors', 'wire', '26', 'DUCT SMOKE DETECTORS', 'SUPPLIED AND WIRED', 'ELECTRICAL CONTRACTOR'],
    [2, 'Duct smoke detectors', 'install', '23', 'DUCT SMOKE DETECTORS', 'MOUNT', 'THE MECHANICAL CONTRACTOR'],
    [4, 'Thermostats', 'furnish', 'others', 'THERMOSTAT', 'TO BE BY', 'FAN COIL MANUFACTURER'],
    [4, 'Motor starters', 'furnish', '23', 'MOTOR STARTERS', 'PROVIDE', 'M2.00'],
    [4, 'Motor starters', 'install', '23', 'MOTOR STARTERS', 'PROVIDE', 'M2.00'],
    [4, 'Variable frequency drives', 'furnish', '23', 'VARIABLE FREQUENCY DRIVE SCHEDULE', 'PROVIDED', 'MECHANICAL CONTRACTOR'],
    [4, 'Variable frequency drives', 'install', '26', 'VARIABLE FREQUENCY DRIVE SCHEDULE', 'INSTALLATION AND POWER WIRING', 'ELECTRICAL CONTRACTOR'],
    [4, 'Variable frequency drives', 'wire', '26', 'VARIABLE FREQUENCY DRIVE SCHEDULE', 'INSTALLATION AND POWER WIRING', 'ELECTRICAL CONTRACTOR'],
    [24, 'Disconnect switches', 'furnish', '26', 'DISCONNECT SWITCHES', 'PROVIDE', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Disconnect switches', 'install', '26', 'DISCONNECT SWITCHES', 'PROVIDE', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Motors', 'furnish', 'others', 'MOTORS', 'FURNISHED AND SET IN PLACE', 'TRADE FURNISHING THE DRIVEN EQUIPMENT'],
    [24, 'Motors', 'install', 'others', 'MOTORS', 'FURNISHED AND SET IN PLACE', 'TRADE FURNISHING THE DRIVEN EQUIPMENT'],
    [24, 'Motors', 'wire', '26', 'MOTORS', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Control wiring', 'furnish', '26', 'CONTROL WIRING', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Control wiring', 'install', '26', 'CONTROL WIRING', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Thermostats', 'install', '26', 'THERMOSTATS', 'FURNISHED FOR INSTALLATION UNDER THIS DIVISION', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [34, 'Duct smoke detectors', 'furnish', '26', 'DUCT SMOKE DETECTORS', 'PROVIDE', 'E6.00'],
    [34, 'Duct smoke detectors', 'install', '26', 'DUCT SMOKE DETECTORS', 'PROVIDE', 'E6.00'],
  ]);
});

test('every quoted phrase is the sheet\'s own words, at a box on that page', () => {
  const words = yavapaiNoteWords();
  for (const c of read().claims) {
    for (const x of c.at!.quotes) {
      const onPage = words.filter((w) => w.page === x.box.page && w.x0 >= x.box.x0 - 0.01 && w.x1 <= x.box.x1 + 0.01 && w.top >= x.box.top - 0.01 && w.bottom <= x.box.bottom + 0.01);
      // The PDF may store a word in pieces ("1." and "PROVIDE"), so compare without spaces.
      const joined = onPage.map((w) => w.text).join('');
      for (const token of x.text.split(/\s+/)) assert.ok(joined.includes(token.replace(/,$/, '')), `"${token}" of "${x.text}" not inside its box on p. ${x.box.page}`);
    }
  }
});

test('the sentences the claims rest on are the real notes', () => {
  const s = (page: number, item: string, role: string) => read().claims.find((c) => c.at!.page === page && c.item === item && c.role === role)!.source;
  assert.equal(s(2, 'Duct smoke detectors', 'install').text, '26. THE MECHANICAL CONTRACTOR SHALL MOUNT REQUIRED DUCT SMOKE DETECTORS SUPPLIED AND WIRED BY THE ELECTRICAL CONTRACTOR.');
  assert.equal(s(2, 'Duct smoke detectors', 'install').location, 'p. 2, note 26');
  assert.equal(s(34, 'Duct smoke detectors', 'install').location, 'p. 34, note 2');
  assert.equal(s(4, 'Thermostats', 'furnish').location, 'p. 4, note 4');
  assert.equal(s(24, 'Control wiring', 'install').text, 'THIS SHALL INCLUDE THE HIGH AND LOW VOLTAGE CONTROL WIRING.');
  // A party taken from the sheet rather than the sentence says so.
  assert.match(read().claims.find((c) => c.at!.page === 34)!.at!.implied!, /no party named; electrical sheet E6\.00/);
});

test('raises the overlap, the gaps and the undefined trade as candidates', () => {
  const { claims, undefinedParties } = read();
  const flagged = noteMatrix(claims)
    .filter((c) => c.status === 'gap' || c.status === 'overlap')
    .map((c) => `${c.item} ${c.role} ${c.status}`);
  assert.deepEqual(flagged, ['Motor starters wire gap', 'Duct smoke detectors install overlap', 'Thermostats wire gap']);
  for (const c of noteMatrix(claims).filter((x) => x.status === 'gap' || x.status === 'overlap')) assert.match(c.summary, /^Candidate RFI: .*Confirm/);
  assert.deepEqual(
    undefinedParties.map((u) => [u.name, u.sheet, u.sentence, u.items]),
    [['FIRE ALARM CONTRACTOR', 'E6.00', 'COORDINATE WITH FIRE ALARM CONTRACTOR.', ['Duct smoke detectors']]],
  );
});

test('the notes become candidate RFIs alongside the schedule findings', () => {
  const { claims, undefinedParties } = read();
  const a = analyze({ mechanical: [['Tag', 'Volts', 'Phase', 'MCA', 'MOCP']], panels: [['Panel', 'System', 'Circuit', 'Description', 'Breaker', 'Poles']], specs: '', noteClaims: claims, undefinedParties });
  assert.deepEqual(
    a.rfis.map((r) => r.subject),
    [
      'Motor starters: no trade named to wire (candidate RFI)',
      'Duct smoke detectors: assigned to two divisions (install)',
      'Thermostats: no trade named to wire (candidate RFI)',
      'Fire alarm contractor: named, scope not defined (candidate RFI)',
    ],
  );
});
