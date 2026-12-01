import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../src/core/analyze.ts';
import { noteMatrix, readDrawingNotes, smokeDetectorApplicability } from '../src/core/drawingNotes.ts';
import { extractAirflow } from '../src/core/pdfTables.ts';
import { yavapaiNoteWords } from './real.ts';

// Real documents: responsibility language on Yavapai sheets M0.00 (p. 2), M2.00 (p. 4),
// E0.00 (p. 24, Division 26 sheet specifications), E0.01 (p. 25, legends) and E6.00 (p. 34). No invented sentences.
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
    // The Division 26 catch-all, applied to every motor-driven item and control on the set.
    [24, 'Motor starters', 'wire', '26', 'ALL MOTORS AND CONTROLS', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Variable frequency drives', 'wire', '26', 'ALL MOTORS AND CONTROLS', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
    [24, 'Thermostats', 'wire', '26', 'ALL MOTORS AND CONTROLS', 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES', 'DIVISION 26 - ELECTRICAL SPECIFICATIONS'],
  ]);
  const general = read().claims.filter((c) => c.at!.general);
  assert.ok(general.every((c) => c.source.text === 'FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES NECESSARY TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS.'));
  assert.ok(general.every((c) => /^assigned by general clause/.test(c.at!.implied!)));
  // "1.PROVIDE FACTORY MOTOR STARTERS." is internal to the unit.
  assert.deepEqual(read().claims.filter((c) => c.at!.factory).map((c) => `${c.item} ${c.role}`), ['Motor starters furnish', 'Motor starters install']);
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

test('the general clause closes the wire gaps; the smoke detectors are ambiguous, not an overlap', () => {
  const { claims, undefinedParties, provide } = read();
  const cells = noteMatrix(claims, { provide });
  assert.deepEqual(
    cells.filter((c) => c.status !== 'consistent' && c.status !== 'single-source').map((c) => `${c.item} ${c.role} ${c.status}`),
    ['Duct smoke detectors install ambiguous'],
  );
  const wire = (item: string) => cells.find((c) => c.item === item && c.role === 'wire')!;
  assert.match(wire('Motor starters').summary, /Assigned by general clause/);
  assert.match(wire('Thermostats').summary, /Assigned by general clause/);
  const smoke = cells.find((c) => c.status === 'ambiguous')!;
  assert.match(smoke.summary, /Ambiguous: both trades may price installation\./);
  // No sheet among these defines "provide" (the app searches every sheet the same way).
  assert.equal(provide, null);
  assert.match(smoke.summary, /'provide' is not defined on the sheets/);
  assert.deepEqual(smoke.claims.map((c) => `${c.source.location}: ${c.phrase}`), ['p. 2, note 26: MOUNT', 'p. 34, note 2: PROVIDE']);
  // The fire alarm contractor stays a candidate, with the legend entry as supporting evidence.
  assert.deepEqual(
    undefinedParties.map((u) => [u.name, u.sheet, u.sentence, u.items, u.support?.map((x) => [x.where, x.text, x.box.page])]),
    [['FIRE ALARM CONTRACTOR', 'E6.00', 'COORDINATE WITH FIRE ALARM CONTRACTOR.', ['Duct smoke detectors'], [['E0.01 legend', 'FIRE ALARM DUCT SMOKE DETECTOR WITH SAMPLING TUBE', 25]]]],
  );
});

test('the 2,000 CFM threshold: no scheduled unit reaches it, so the smoke detector finding is a note', () => {
  const { claims, provide } = read();
  const a = smokeDetectorApplicability(claims, extractAirflow(yavapaiNoteWords(), 39))!;
  assert.equal(a.threshold, 2000);
  assert.equal(a.note.text, '2) PROVIDE DUCT SMOKE DETECTORS FOR ALL HVAC UNITS SUPPLYING 2,000 CFM OR MORE.');
  assert.equal(a.note.where, 'E6.00 note 2');
  assert.equal(a.scheduled.length, 43);
  assert.deepEqual(a.meeting, []);
  const smoke = noteMatrix(claims, { provide, applicability: a }).find((c) => c.item === 'Duct smoke detectors' && c.role === 'install')!;
  assert.equal(smoke.severity, 'info');
  assert.equal(
    smoke.why,
    'E6.00 note 2 requires them only for HVAC units supplying 2,000 CFM or more. The scheduled supply airflows (M2.00) are 1190 CFM (41 units) and 1485 CFM (2 units); none reaches 2,000. Units with no scheduled airflow are not judged. Downgraded to a note: the detectors may not be required.',
  );
});

test('testing agency and VRF communication wiring are raised with their quotes', () => {
  const { questions } = read();
  assert.deepEqual(
    questions.map((q) => [q.kind, q.subject, q.quotes.map((x) => `${x.where}: ${x.text}`)]),
    [
      [
        'not_assigned',
        'Smoke detectors testing: responsibility not assigned (candidate RFI)',
        [
          'M0.00 note 34: 34. SMOKE DETECTORS SHALL BE TESTED BY AN APPROVED TESTING AGENCY OR A QUALIFIED THIRD-PARTY SPECIAL INSPECTOR.',
          'M0.00 note 34: THE SPECIAL INSPECTOR / TESTING AGENCY SHALL BE AN INDEPENDEDT THIRD PARTY INDIVIDUAL OR FIRM AND SHALL NOT BE THE INSTALLING CONTRACTOR.',
          'M0.00 note 34: SPECIAL INSPECTIONS SHALL BE AS SPECIFIED IN CHAPTER 17 OF THE INTERNATIONAL BUILDING CODE AS AMENDED.',
        ],
      ],
      [
        'confirm',
        'VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)',
        [
          'E0.00 note A: FURNISH AND INSTALL ALL CONDUIT, WIRING, CIRCUIT PROTECTIVE DEVICES, SWITCHES AND SUCH OTHER APPURTENANCES NECESSARY TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS.',
          'E0.00 note A: THIS SHALL INCLUDE THE HIGH AND LOW VOLTAGE CONTROL WIRING.',
          'M2.00 note 4: THERMOSTAT TO BE BY FAN COIL MANUFACTURER AND BE A TOUCHSCREEN PROGRAMMABLE UNIT.',
          'M2.00: VARIABLE REFRIGERANT FLOW FAN COIL SCHEDULE',
        ],
      ],
    ],
  );
  // Every quote is on the sheet, at its box.
  const words = yavapaiNoteWords();
  for (const x of questions.flatMap((q) => q.quotes)) {
    const inBox = words.filter((w) => w.page === x.box.page && w.x0 >= x.box.x0 - 0.01 && w.x1 <= x.box.x1 + 0.01 && w.top >= x.box.top - 0.01 && w.bottom <= x.box.bottom + 0.01);
    const joined = inBox.map((w) => w.text).join('');
    for (const token of x.text.split(/\s+/)) assert.ok(joined.includes(token), `"${token}" of "${x.text}"`);
  }
});

test('the notes become candidate RFIs alongside the schedule findings', () => {
  const { claims, undefinedParties, questions, provide } = read();
  const empty = { mechanical: [['Tag', 'Volts', 'Phase', 'MCA', 'MOCP']], panels: [['Panel', 'System', 'Circuit', 'Description', 'Breaker', 'Poles']], specs: '', noteClaims: claims, undefinedParties, noteQuestions: questions, provideDefinition: provide };
  // Without airflow, the smoke detector question stays a candidate RFI.
  assert.deepEqual(
    analyze(empty).rfis.map((r) => r.subject),
    [
      // One issue: the smoke detectors and the fire alarm contractor named in the same note.
      'Duct smoke detectors: ambiguous, both trades may price it (install); fire alarm contractor named, scope not defined',
      'Smoke detectors testing: responsibility not assigned (candidate RFI)',
      'VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)',
    ],
  );
  // With the scheduled airflow it is downgraded to a note and drops out of the RFIs.
  const a = analyze({ ...empty, airflow: extractAirflow(yavapaiNoteWords(), 39) });
  assert.deepEqual(
    a.rfis.map((r) => r.subject),
    [
      'Fire alarm contractor: named, scope not defined (candidate RFI)',
      'Smoke detectors testing: responsibility not assigned (candidate RFI)',
      'VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)',
    ],
  );
  assert.match(a.rfis[0]!.question, /The E0\.01 legend shows “FIRE ALARM DUCT SMOKE DETECTOR WITH SAMPLING TUBE”\./);
});
