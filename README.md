# Crosscheck

Mechanical–electrical coordination for construction bid sets, read straight from the drawing PDFs.

Demo: https://pharzy1.github.io/crosscheck/ (static; no server, no AI calls, no analytics).

Drop in the mechanical and electrical drawings (and the spec book, if you have it). Crosscheck finds the equipment and panel schedules on the sheets and answers two questions estimators otherwise answer with a highlighter:

1. **Does every piece of equipment have the right circuit?** Voltage and phase delivered by the breaker; breaker between the nameplate MCA and MOCP; conductors that carry the MCA; equipment with no circuit; circuits for equipment that isn't scheduled; tags written two ways.
2. **Does every trade know it's theirs?** Who furnishes, installs and wires interface items across Divisions 23, 26 and 28, and where the sections disagree.

Every finding shows both documents side by side, and **View on the drawing** opens the actual sheet with the row outlined and the values the finding rests on marked in red. Every problem becomes a pre-bid RFI that cites its sources: one RFI per underlying issue, however many sheets it shows up on, ranked so what changes what is bought or priced comes first, then responsibility, then bookkeeping. The app opens on the **Top findings**, each with what is at stake for the bidder and a link to every sheet it cites.

## On a real bid set

Yavapai County HVAC Upgrades, Fair Street (Prescott, AZ): 39 sheets of public construction documents, hosted unchanged in `public/real/` with a link to the [official posting](https://www.yavapaiaz.gov/files/sharedassets/public/v/1/bids/facilites/hvac-system-upgrade/11.6.24-fair-street-hvac-upgrades.pdf). The app opens on it.

```
npm run eval
  read 8 schedules in 19 ms
  units     72/72 match the hand transcription (volts, phase, MCA, MOCP)
  circuits  30/30 equipment circuits match (breaker, poles)
  findings  8/8 match the findings from the transcription

  New: E6.00 Mechanical Equipment Connection Schedule (layout reader)
  rows      71/71 match the hand transcription exactly (every column but KW, which is blacked out on the sheet)
  new findings, M2.00 vs E6.00 vs E7.00 (22 to verify, 1 note)
```

Possible conflicts it reports, each confirmed on the sheets by hand:

- a condensing-unit chassis rated 100 A MOCP on sheet M2.00, fed by a 110 A breaker on switchboard DPRA (E7.00)
- two scheduled units with no circuit, and two circuits for units that aren't scheduled; Crosscheck pairs them as likely the same units under the wrong tags
- ten reused 40 A breakers each feeding fan coils rated 15 A MOCP. Read with M2.00 and E7.00 only, that is one question (do the manufacturer's instructions allow a shared breaker?); with E6.00, see below
- a tag typo on a panel schedule

Comparing the mechanical schedule (M2.00), the electrical connection schedule (E6.00) and the panel schedules (E7.00) pair by pair adds, each with both values boxed on their sheets:

- condensing units CU-D1 and CU-D2: M2.00 lists 66 A and 60 A MCA (MOCP 110 A and 100 A); E6.00 lists both at 70.0 A MCA, 110 A MOCP, which is what the panel is built to. The electrical design may have been sized from different equipment data
- E6.00 puts BCC-F-4 on AC1A 30,32, the circuit E7.00 labels "BCC-D-4, BCC-D-5, BCC-F-3": evidence that BCC-D-5 on the panel is BCC-F-4. FC-D-8 is on E6.00 and E7.00 but not M2.00 (which has FC-E-7 instead)
- E6.00 gives every fan coil and BCC its own fused disconnect (30/15/3; its schedule note 1 says "DISCONNECTS ARE SHOWN AS FRAME RATING / FUSE SIZE"), each fused at or below the unit's MOCP. So the shared 40 A breakers are not raised against the MOCP; each circuit gets a note instead. What remains is one question: the only conductor size the set gives for those circuits is #12 (20 A at the 60 °C basis E6.00 note B states), on 40 A breakers that E7.00 marks "R" ("REUSE EXISTING CIRCUIT BREAKER FOR NEW LOAD"), and no sheet says whether #12 is the branch circuit or the disconnect-to-unit run. Raised as one RFI: ten new HVAC loads reuse existing branch circuits whose conductor size and condition aren't shown; confirm the existing conductors are adequate
- conductors: E6.00 gives wire sizes the panel schedules don't, so the conductor check runs on a real set, at the set's own basis (60 °C up to #1 AWG, 75 °C above): 71 units, none below its MCA

They are conflicts between documents to verify, not verdicts on the design: the engineer of record decides.

## Measured

Every number here is copied from a file in `results/`.

- **Layout reader, Yavapai** (`results/eval-layout-yavapai-2026-12-03.md`): 72/72 units, 30/30 equipment circuits and 8/8 findings match the hand transcription.
- **AI reader, Yavapai, blind first run** (`results/eval-ai-yavapai-2026-12-01.md`; claude-opus-5-5, 137,332 input + 24,739 output tokens, $1.04):
  - M2.00: 72/72 units found, 72/72 correct on volts, phase, MCA and MOCP.
  - E6.00: 71/71 rows found, 71/71 correct on description, location, voltage, phases, MCA, MOCP and disconnect.
  - E7.00: 69 of 87 circuits found; the 18 not found are all SPARE rows. Description, breaker and poles 69/69; full circuit number 46/69 (same answers, scored with the fixed scorer below).
  - 0 cells rejected. Findings: 8/8 between equipment and panel schedules; 5/5 of the three-schedule findings that don't need E6.00 circuit numbers (17 more need E6.00's circuit column, which the reader has no field for).
  - The verifier passed 23 wrong values: multi-pole circuit numbers cut to their first number ("1" for 1-3-5). The findings and RFIs were the same; their text named the wrong circuits.
- **Fix, scored post-hoc on the same set (not blind):** a multi-pole circuit is now completed from the sheet's own words, following its circuit column down with the step taken from that column. Full circuit number 69/69.
- **Scorer fix (d8611d8):** panel circuits were paired by description, which repeats within a panel; the first printout's breaker 58/69 and circuit number 27/69 came from that.
- **SPARE rows:** the prompt tells the reader to skip SPARE and SPACE rows, so the scorer reports them apart from the circuits it scores.
- **Hoffman Estates, blind, no labels** (`results/eval-ai-hoffman-2026-12-03.md`, $0.75): a seeded sample of 15 kept rows checked on the rendered sheets, 15/15 correct. That measures precision of kept rows, not recall: on E1.00 the model returned 87 equipment rows and the reader kept 32 (9 rejected, 46 dropped because `verifyReading` keeps one row per tag and this schedule repeats tags; tag 6 is two different items, and the second is lost). Its 39 findings all come from tag-based matching on a set with no mechanical schedule and are unconfirmed. The dedupe is not fixed yet.

## Who does what, from the drawing notes

Yavapai has no project manual, but its sheets say who does what. Crosscheck reads those notes and builds the responsibility grid from them, every cell linked to its quoted phrase and its box on the sheet. Candidate RFIs it raises there, for a person to confirm on the sheets:

- **Duct smoke detectors, install (ambiguous: both trades may price installation):** sheet M0.00 note 26 says the mechanical contractor mounts them; sheet E6.00 note 2 tells the electrical side to "PROVIDE" them, and "provide" is not defined on the sheets. E6.00 requires them only for units supplying 2,000 CFM or more. No schedule reaches that (M2.00 fan coils: 1190 and 1485 CFM), but M3.11 says "VERIFY EXISTING HEAT RECOVERY UNIT (HX-1) MAINTAINS 8000 CFM AIR FLOW", and HX-1 is in this project's work (MD1.11 note 2, the M3.11 flag notes, plan tags on M3.11 and E4.11), so the note may apply to HX-1 and the item stays an RFI.
- **Smoke detector testing, responsibility not assigned:** M0.00 note 34 requires an approved testing agency that "SHALL NOT BE THE INSTALLING CONTRACTOR"; no sheet says who engages it.
- **VRF communication wiring, confirm:** the thermostats are by the fan coil manufacturer (M2.00 note 4) and the only wiring assignment is E0.00's general clause giving Division 26 "ALL MOTORS AND CONTROLS", including "HIGH AND LOW VOLTAGE CONTROL WIRING". Whether that covers the VRF communication wiring is the question.
- **Fire alarm contractor:** named on E6.00 ("coordinate with fire alarm contractor") but given no scope anywhere in the set; the E0.01 legend shows a "FIRE ALARM DUCT SMOKE DETECTOR WITH SAMPLING TUBE".

A general clause like E0.00's ("… NECESSARY TO COMPLETE CONNECTION OF ALL MOTORS AND CONTROLS") assigns the wire role for every motor-driven item and control on the set, and the grid says "assigned by general clause". Factory items ("PROVIDE FACTORY MOTOR STARTERS") are internal to the unit and never a scope gap.

## How it reads drawings

CAD exports keep every piece of text at its position on the sheet. The **layout reader** rebuilds schedules from that geometry: column tables, two-sided panelboards, switchboards, electrical connection schedules, MCA/MOCP listed per chassis, several units on one breaker, rotated sheets, text stored one character at a time. Every value keeps its page and box.

Real drawing sets lay schedules out every way imaginable, so pages the layout reader can't parse go to the **AI reader** (Claude). The model never writes a value: it returns word IDs from the PDF's own text layer, and the code rebuilds each value from those words and checks it is one contiguous phrase on the sheet, that numbers parse and tags look like tags, that every cell of a row sits on that row's line (a value borrowed from the next row is rejected), and that each value sits under its own column header (MCA under "MCA", breaker under "TRIP" or a vertical "AMPS"; swapped values are rejected). A value with no matching header on the page is used but listed as "column unverified". Anything that fails is rejected and listed, never used. Scanned drawings have no text layer; Crosscheck says so instead of guessing.

`npm run eval:ai` runs the AI reader on the real sets in `validation/` and scores it against hand labels where they exist (responses are cached, so re-runs are free). It needs an `ANTHROPIC_API_KEY` in `.env.local`.

## Checks

| Check | Rule |
| --- | --- |
| Voltage | Nameplate to system: 460 V → 480 V, 200/208 V → 208 V, 115 V → 120 V, 277 V → 277 V; a 2-pole breaker on 208Y/120 V delivers 208 V. A 230 V-only unit on 208 V is flagged to confirm. |
| Phase | Three-phase equipment needs a 3-pole breaker on a three-phase panel. |
| Breaker | At most the nameplate MOCP, at least the MCA. Cited: NEC 440.22 and 110.3(B) for units the schedule describes as having a compressor (condensing units, heat pumps, rooftop units, chillers, packaged or DX units); NEC 110.3(B), installation per listing and labeling, for all others. Several units on one breaker above their MOCP is raised as a question (do the manufacturer's instructions allow it?), unless the connection schedule gives each unit its own fused disconnect at or below its MOCP; then the circuit gets a note with its breaker and conductor sizes. Breakers the panel schedule marks for reuse, with no conductor size on any sheet, are raised as one RFI asking whether the existing conductors are adequate (no code citation: no conductor size is known). |
| Conductors | Copper ampacity from the 75 °C column of NEC Table 310.16, at least the MCA. This assumes 75 °C-rated terminations (see NEC 110.14(C)). Where the panel schedules give no wire sizes, the electrical connection schedule's are used (Yavapai E6.00: 71 units). When the set states its own ampacity basis (E6.00 note B: "APPLIED AT 60° C AMPACITIES FOR SIZES UP TO #1 AWG"), that basis is applied and quoted: the 60 °C column up to #1, 75 °C above. Both columns are in `electrical.ts`, to be verified against NEC Table 310.16 in the adopted edition. |
| Three schedules | Mechanical equipment schedule vs electrical connection schedule vs panel schedules, pair by pair: voltage, phase, MCA, MOCP, breaker and circuit. A mechanical-vs-connection difference is raised even when the panel matches one of them. Listed apart from the findings above. |
| Missing panel schedules | If no circuit names a scheduled unit, one note says the equipment-to-circuit checks were skipped, instead of "no circuit" on every unit. |
| Responsibility | From the specifications and from the notes on the drawings (general notes, sheet specifications, schedule remarks). Every claim quotes the sheet: the item, the role ("SUPPLIED AND WIRED") and the party ("BY THE ELECTRICAL CONTRACTOR") are phrases rebuilt from the PDF's words, each with its box. An imperative with no party ("PROVIDE DUCT SMOKE DETECTORS…") takes the sheet's discipline or Division heading as the party and says so. Flags, all as candidate RFIs: a role two notes give to different trades (overlap), or where one only says "provide" and the set doesn't define it (ambiguous); a role no note names anyone for (gap); a trade the notes name but never give work to; work no sheet assigns to anyone (testing agencies). A note limited by a threshold ("units supplying 2,000 CFM or more") is checked against airflow from the equipment schedules only, and downgraded to a note if no scheduled unit qualifies. |

Citations are pointers for a person to check, not statements of the code. Verify each against the edition adopted for the project.

## Labs

The scope letter and the addendum comparison are experimental and hidden by default. Add `?labs` to the URL to show them.

## Development

Node 24 or later.

```
npm ci
npm run dev
npm test
npm run eval
npm run lint && npm run typecheck && npm run build
```

`src/core` has no UI or network code.

`npm run build` produces the public demo for GitHub Pages (base `/crosscheck/`), deployed by `.github/workflows/pages.yml` on push to main. It has no server: the AI reader and the reviewer are off, and the AI readings it shows are the cached, verified ones in `results/ai-readings-yavapai-2026-12-01.json` (regenerate with `node scripts/ai-readings.ts`, which needs the local model cache). The build also reads the hosted Yavapai PDF once (`scripts/read-demo.ts`, the same pdf.js and reading code the browser uses) into `public/real/yavapai-fair-street/reading.json`, so the page shows its findings without first downloading the 5 MB PDF; the PDF loads in the background and on "View on the drawing". pdf.js is bundled from the pinned `pdfjs-dist`, with no CDN. `npm run preview` serves that build the same way. `npm run dev` keeps the API routes, which need Anthropic credentials (an `ant auth login` profile or `ANTHROPIC_API_KEY` in `.env.local`).

**Tests (54).** No synthetic documents; every document-based test uses real public bid documents.

- **33 tests on real documents:** word positions and hand transcriptions of Yavapai sheets M2.00, E6.00 (connection schedule) and E7.00; the notes, schedule remarks, legends, plan tags and Division 26 sheet specifications on Yavapai sheets M0.00, M2.00, MD1.11, M3.11, E0.00, E0.01, E4.01, E4.11 and E6.00; and pages from the Delcastle Technical High School HVAC renovation spec book (Delaware).
- **13 verifier tests:** hand-written model answers, right and wrong, checked against real document text (Yavapai page words for the AI table reader; a real Delcastle sentence for the spec-sentence reviewer).
- **8 rule tests with hand-written values:** the electrical rules (7) and one input-format check (1). They test the rules, not any document.

## License

MIT
