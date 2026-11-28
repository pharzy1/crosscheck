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
- ten reused 40 A breakers each feeding fan coils rated 15 A MOCP, raised as one question: confirm the manufacturer permits grouping
- a tag typo on a panel schedule

They are conflicts between documents to verify, not verdicts on the design: the engineer of record decides.

## How it reads drawings

CAD exports keep every piece of text at its position on the sheet. The **layout reader** rebuilds schedules from that geometry: column tables, two-sided panelboards, switchboards, MCA/MOCP listed per chassis, several units on one breaker, rotated sheets, text stored one character at a time. Every value keeps its page and box.

Real drawing sets lay schedules out every way imaginable, so pages the layout reader can't parse go to the **AI reader** (Claude). The model never writes a value: it returns word IDs from the PDF's own text layer, and the code rebuilds each value from those words and checks it is one contiguous phrase on the sheet, that numbers parse and tags look like tags. Anything that fails is rejected and listed, never used. Scanned drawings have no text layer; Crosscheck says so instead of guessing.

`npm run eval:ai` runs the AI reader on the real sets in `validation/` and scores it against hand labels where they exist (responses are cached, so re-runs are free). It needs an `ANTHROPIC_API_KEY` in `.env.local`.

## Checks

| Check | Rule |
| --- | --- |
| Voltage | Nameplate to system: 460 V → 480 V, 200/208 V → 208 V, 115 V → 120 V, 277 V → 277 V; a 2-pole breaker on 208Y/120 V delivers 208 V. A 230 V-only unit on 208 V is flagged to confirm. |
| Phase | Three-phase equipment needs a 3-pole breaker on a three-phase panel. |
| Breaker | At most the nameplate MOCP (NEC 440.22), at least the MCA. Several units on one breaker: confirm the manufacturer allows it. |
| Conductors | 75 °C copper ampacity (NEC Table 310.16) at least the MCA. |
| Responsibility | Phrases such as "furnished and installed under Division 26"; *this Division* means the section's own division. |

Verify code citations against the edition adopted for the project.

## Development

Node 24 or later.

```
npm install
npm run dev
npm test          # tests run on real public documents only
npm run eval
npm run lint && npm run typecheck && npm run build
```

`src/core` has no UI or network code. Test fixtures are word positions and hand transcriptions from the Yavapai County sheets, and pages from the Delcastle Technical High School HVAC renovation spec book (Delaware), both public bid documents.

## License

MIT
