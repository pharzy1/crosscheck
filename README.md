# Crosscheck

**Live demo:** _deploying_

Mechanical–electrical coordination for construction bid sets. Crosscheck reads the mechanical equipment schedule, the panel schedules and the Division 23/26/28 spec sections, and answers the two questions estimators otherwise answer by hand with a highlighter:

1. **Does every piece of equipment have the right circuit?** Voltage and phase delivered by the breaker, breaker between the nameplate MCA and MOCP, conductors that carry the MCA, equipment with no circuit, and circuits for equipment that no longer exists.
2. **Does every trade know it's theirs?** Who furnishes, installs and wires disconnects, starters, VFDs, control wiring, power to control panels and duct smoke detectors, section by section, with **gaps** (each section hands it to another trade, so nobody prices it) and **overlaps** (two divisions both price it).

Every finding shows both documents side by side with the fields it rests on marked, and every problem becomes a pre-bid RFI that cites its sources.

**It reads the drawings themselves.** Drop in the mechanical and electrical drawing PDFs and the spec book: Crosscheck finds the equipment and panel schedules on the sheets, rebuilds each table from where its text sits, and keeps every value tied to its sheet and position. **View on the drawing** opens the sheet with the row outlined and the values the finding rests on marked in red, so the PDF stays the check.

Then it does the work a subcontractor does next:

- **Scope letter.** Pick your trade (Division 26, 23 or 28) and get a draft of the inclusions, exclusions and clarifications for your bid. Each line cites the section and paragraph and points at its RFI. For every gap or overlap you choose whether your price carries it; disagreements default to *include*, because if both trades exclude an overlap it becomes a gap.
- **Addenda.** Load the next issue and see which problems it resolved, which are still open and which it created, every schedule value that moved, and every scope assignment that changed. The sample Addendum 1 fixes five problems, creates a new one (CU-2 was upsized without upsizing its breaker), closes the disconnect gap and opens a new one for duct smoke detectors.
- **Coordination report.** One printable page for the estimator or PM: counts, schedule conflicts, scope disputes and the RFIs to send.

## Why

Coordination misses are found in the field, as change orders: a 60 A breaker on a unit with a 50 A MOCP, a 115 V fan on a 2-pole 208 V circuit, a disconnect that Division 23 says is electrical's and Division 26 says is mechanical's. They are cheap to catch before bid day and expensive after award.

## Results on the sample bid set

The sample is a synthetic three-story medical office building: 23 scheduled units, five panels, seven spec sections, with errors planted and hand-labelled in [`public/samples/truth.json`](public/samples/truth.json).

```
npm run eval
Schedule findings     8/8 caught, 0 false alarms
Responsibility matrix 14/14 cells correct
Unclear sentences     1/1 caught, 0 false alarms
RFIs drafted          11
```

The disconnect switch gap alone affects 12 scheduled units.

### From PDF

The **Bid set (PDF)** view reads the same project from `public/samples/bid-set-drawings.pdf` (4 sheets) and `bid-set-specs.pdf` (9 pages), with no spreadsheets, and gets the same answers: 8/8 findings, 14/14 responsibility cells, the unclear sentence, 11 RFIs.

The reader handles what real CAD exports look like, tested on a public 39-sheet HVAC retrofit bid set (read in about 0.4 s in the browser):

- equipment schedules whose headers sit in tall cells above and below the header line, and several schedules side by side on one sheet
- two-sided panelboard schedules (odd circuits left, even right) and switchboard schedules with frame and trip columns
- condensing units with MCA/MOCP per chassis, fed as CU-A1, CU-A2 on the switchboard
- several fan coils on one breaker ("FC-D-6, FC-D-7, FC-D-8, FC-E-3")
- sheets stored rotated, text stored one character at a time, title-block lettering on the same line as a header

Scanned drawings have no text layer; Crosscheck says so instead of guessing.

### At scale

The **At scale** view generates a 13-story tower (292 units on 28 panels), sizes every circuit correctly, then plants four of each error at random. The schedules use the mixed formatting real ones do: `3-#8 & 1-#12G`, `40A`, `40/3`, `480/277V, 3Ø, 4W`, tags written `EF 3-01` or `VAV3-07`. Because the generator knows what it planted, accuracy is measured, not eyeballed:

```
seed 1     292 units, 28 panels: 28/28 caught, 0 false alarms, 2.7 ms
seed 7     292 units, 28 panels: 28/28 caught, 0 false alarms, 1.8 ms
seed 42    292 units, 28 panels: 28/28 caught, 0 false alarms, 1.7 ms
seed 99    292 units, 28 panels: 28/28 caught, 0 false alarms, 1.3 ms
seed 2026  292 units, 28 panels: 28/28 caught, 0 false alarms, 1.7 ms
```

## How it decides

| Check | Rule |
| --- | --- |
| Voltage | Nameplate to system: 460 V → 480 V, 200/208 V → 208 V, 115 V → 120 V, 277 V → 277 V. A 2-pole breaker on 208Y/120 V delivers 208 V; a 1-pole delivers 120 V. A 230 V-only unit on 208 V is flagged to confirm. |
| Phase | Three-phase equipment needs a 3-pole breaker on a three-phase panel. |
| Breaker | At most the nameplate MOCP (NEC 440.22), at least the MCA. |
| Conductors | 75 °C copper ampacity (NEC Table 310.16) at least the MCA. |
| Tags | `EF1`, `EF-1` and `ef-1` match; a variant is noted so both schedules can use one tag. |
| Responsibility | Reads phrases such as “furnished and installed by Division 26” or “wired under this Division”. *This Division* means the section's own division. |
| Unclear language | A sentence that names an item and a duty but no party (“shall be coordinated with the mechanical contractor as required”) becomes an RFI. |

Rules fire only when the numbers clearly disagree. It flags what to verify; the engineer of record decides.

### Ask Reviewer

For unclear spec sentences, **Ask Reviewer** sends that one sentence to Claude, which must quote the sentence word for word for every claim it makes. Readings whose quotes aren't in the sentence are discarded, and a person accepts a reading before it changes the matrix. Without an `ANTHROPIC_API_KEY`, the feature is off and the sentence stays an RFI.

## Your own documents

**Check your own documents** takes:

- Drawings as PDF (exported from CAD), or the schedules as CSV or Excel. Equipment schedules need Tag, Volts, Phase, MCA and MOCP; panel schedules need a row per circuit. Title rows above the header are fine.
- Specifications (optional), as PDF or text: Divisions 23, 26 and 28.

Tick **This is an addendum** to compare the upload with what's loaded. Files are read in the browser.

## Development

Node 24 or later.

```
npm install
npm run dev        # http://localhost:5173
npm test
npm run eval
npm run lint && npm run typecheck && npm run build
```

`src/core` has no UI or network code: schedule parsing, electrical rules, the spec reader and RFI drafting are plain functions with tests in `tests/`.

## License

MIT
