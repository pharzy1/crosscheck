# Crosscheck

**Live demo:** _deploying_

Mechanical–electrical coordination for construction bid sets. Crosscheck reads the mechanical equipment schedule, the panel schedules and the Division 23/26/28 spec sections, and answers the two questions estimators otherwise answer by hand with a highlighter:

1. **Does every piece of equipment have the right circuit?** Voltage and phase delivered by the breaker, breaker between the nameplate MCA and MOCP, conductors that carry the MCA, equipment with no circuit, and circuits for equipment that no longer exists.
2. **Does every trade know it's theirs?** Who furnishes, installs and wires disconnects, starters, VFDs, control wiring, power to control panels and duct smoke detectors, section by section, with **gaps** (each section hands it to another trade, so nobody prices it) and **overlaps** (two divisions both price it).

Every finding shows both documents side by side with the fields it rests on marked, and every problem becomes a pre-bid RFI that cites its sources.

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

- Mechanical equipment schedule, CSV or Excel: Tag, Volts, Phase, MCA, MOCP (plus optional Description, Disconnect, Sheet, Remarks). Title rows above the header are fine.
- Panel schedules, CSV or Excel: one row per circuit with Panel, System, Circuit, Description, Breaker, Poles, Wire.
- Spec text (optional): sections copied from the spec book, pages marked `--- page 211 ---`.

Files are read in the browser.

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
