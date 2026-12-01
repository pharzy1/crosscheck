# Crosscheck

Mechanical–electrical coordination for construction bid sets, read straight from the drawing PDFs.

Drop in the mechanical and electrical drawings (and the spec book, if you have it). Crosscheck finds the equipment and panel schedules on the sheets and answers two questions estimators otherwise answer with a highlighter:

1. **Does every piece of equipment have the right circuit?** Voltage and phase delivered by the breaker; breaker between the nameplate MCA and MOCP; conductors that carry the MCA; equipment with no circuit; circuits for equipment that isn't scheduled; tags written two ways.
2. **Does every trade know it's theirs?** Who furnishes, installs and wires interface items across Divisions 23, 26 and 28, and where the sections disagree.

Every finding shows both documents side by side, and **View on the drawing** opens the actual sheet with the row outlined and the values the finding rests on marked in red. Every problem becomes a pre-bid RFI that cites its sources.

## On a real bid set

Yavapai County HVAC Upgrades, Fair Street (Prescott, AZ): 39 sheets of public construction documents, hosted unchanged in `public/real/` with a link to the [official posting](https://www.yavapaiaz.gov/files/sharedassets/public/v/1/bids/facilites/hvac-system-upgrade/11.6.24-fair-street-hvac-upgrades.pdf). The app opens on it.

```
npm run eval
  read 8 schedules in 19 ms
  units     72/72 match the hand transcription (volts, phase, MCA, MOCP)
  circuits  30/30 equipment circuits match (breaker, poles)
  findings  8/8 match the findings from the transcription
```

Possible conflicts it reports, each confirmed on the sheets by hand:

- a condensing-unit chassis rated 100 A MOCP on sheet M2.00, fed by a 110 A breaker on switchboard DPRA (E7.00)
- two scheduled units with no circuit, and two circuits for units that aren't scheduled; Crosscheck pairs them as likely the same units under the wrong tags
- ten reused 40 A breakers each feeding fan coils rated 15 A MOCP, raised as one question: do the manufacturer's installation instructions allow these units on a shared breaker?
- a tag typo on a panel schedule

They are conflicts between documents to verify, not verdicts on the design: the engineer of record decides.

## Who does what, from the drawing notes

Yavapai has no project manual, but its sheets say who does what. Crosscheck reads those notes and builds the responsibility grid from them, every cell linked to its quoted phrase and its box on the sheet. Candidate RFIs it raises there, for a person to confirm on the sheets:

- **Duct smoke detectors, install:** sheet M0.00 note 26 says the mechanical contractor mounts them; sheet E6.00 note 2 tells the electrical side to provide them.
- **Thermostats, wire:** M2.00 says the fan coil manufacturer furnishes them and E0.00 says they are installed under Division 26, but no note says who wires them (E0.00 gives "high and low voltage control wiring" to Division 26, which may cover it).
- **Motor starters, wire:** M2.00 asks for factory motor starters; no note says who wires them.
- **Fire alarm contractor:** named on E6.00 ("coordinate with fire alarm contractor") but given no scope anywhere in the set.

## How it reads drawings

CAD exports keep every piece of text at its position on the sheet. The **layout reader** rebuilds schedules from that geometry: column tables, two-sided panelboards, switchboards, MCA/MOCP listed per chassis, several units on one breaker, rotated sheets, text stored one character at a time. Every value keeps its page and box.

Real drawing sets lay schedules out every way imaginable, so pages the layout reader can't parse go to the **AI reader** (Claude). The model never writes a value: it returns word IDs from the PDF's own text layer, and the code rebuilds each value from those words and checks it is one contiguous phrase on the sheet, that numbers parse and tags look like tags. Anything that fails is rejected and listed, never used. Scanned drawings have no text layer; Crosscheck says so instead of guessing.

`npm run eval:ai` runs the AI reader on the real sets in `validation/` and scores it against hand labels where they exist (responses are cached, so re-runs are free). It needs an `ANTHROPIC_API_KEY` in `.env.local`.

## Checks

| Check | Rule |
| --- | --- |
| Voltage | Nameplate to system: 460 V → 480 V, 200/208 V → 208 V, 115 V → 120 V, 277 V → 277 V; a 2-pole breaker on 208Y/120 V delivers 208 V. A 230 V-only unit on 208 V is flagged to confirm. |
| Phase | Three-phase equipment needs a 3-pole breaker on a three-phase panel. |
| Breaker | At most the nameplate MOCP, at least the MCA. Cited: NEC 440.22 and 110.3(B) for units the schedule describes as having a compressor (condensing units, heat pumps, rooftop units, chillers, packaged or DX units); NEC 110.3(B), installation per listing and labeling, for all others. Several units on one breaker above their MOCP is raised as a question: do the manufacturer's instructions allow it? |
| Conductors | Copper ampacity from the 75 °C column of NEC Table 310.16, at least the MCA. This assumes 75 °C-rated terminations (see NEC 110.14(C)). **Not yet run on a real set:** the Yavapai panel schedules give no wire sizes. |
| Missing panel schedules | If no circuit names a scheduled unit, one note says the equipment-to-circuit checks were skipped, instead of "no circuit" on every unit. |
| Responsibility | From the specifications and from the notes on the drawings (general notes, sheet specifications, schedule remarks). Every claim quotes the sheet: the item, the role ("SUPPLIED AND WIRED") and the party ("BY THE ELECTRICAL CONTRACTOR") are phrases rebuilt from the PDF's words, each with its box. An imperative with no party ("PROVIDE DUCT SMOKE DETECTORS…") takes the sheet's discipline or Division heading as the party and says so. Flags, all as candidate RFIs: a role two notes give to different trades (overlap); a role no note names anyone for (gap); a trade the notes name but never give work to. |

Citations are pointers for a person to check, not statements of the code. Verify each against the edition adopted for the project.

## Development

Node 24 or later.

```
npm install
npm run dev
npm test
npm run eval
npm run lint && npm run typecheck && npm run build
```

`src/core` has no UI or network code.

**Tests (36).** No synthetic documents; every document-based test uses real public bid documents.

- **21 tests on real documents:** word positions and a hand transcription of Yavapai sheets M2.00 and E7.00; the general notes, schedule remarks and Division 26 sheet specifications on Yavapai sheets M0.00, M2.00, E0.00 and E6.00; and pages from the Delcastle Technical High School HVAC renovation spec book (Delaware).
- **8 verifier tests:** hand-written model answers, right and wrong, checked against real document text (Yavapai page words for the AI table reader; a real Delcastle sentence for the spec-sentence reviewer).
- **7 rule tests with hand-written values:** the electrical rules (6) and one input-format check (1). They test the rules, not any document.

## License

MIT
