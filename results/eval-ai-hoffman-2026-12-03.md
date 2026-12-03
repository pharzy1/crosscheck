# AI schedule reader: Hoffman Estates (blind, no labels)

Run 2026-12-03, model claude-opus-5-5 (effort medium), code at 653ad7a. Prompt, verifier and page filter unchanged.
No hand labels exist for this set, so nothing below is scored; the findings are candidates, not confirmed.
Why this set: of the two, it is the one with panel schedules (E4.00) and an equipment connection schedule with MCA (E1.00).
It has no mechanical schedule; High Springs has a one-unit rooftop schedule (M001) and no panel schedules.
A by-eye check of 15 seeded rows is pending.

## Eval output, verbatim (`node --env-file-if-exists=.env.local scripts/eval-ai.ts hoffman`)

```
.env.local not found. Continuing without it.

=== hoffman: 52 sheets, 4 sent to the model (3, 11, 12, 13)
Usage this run: 60102 input + 25386 output tokens = $0.75 at $4/$20 per million (cached pages free)
  p.3 p. 3: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 5162 in / 18 out
  p.11 E1.00: model returned 87 equipment rows, 0 circuits; kept 32 + 0; rejected 9; column unverified 0; usage 25119 in / 11783 out
  p.12 E2.00: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 6511 in / 18 out
  p.13 E4.00: model returned 0 equipment rows, 137 circuits; kept 0 + 99; rejected 38; column unverified 0; usage 23310 in / 13567 out
Layout reader for comparison: 0 units, 0 circuits
Rejected cells: 47
  35 × column: breaker "…" sits under a PHASE header, not BREAKER
  9 × column: volts "…" sits under a CIRCUIT header, not VOLTS
  3 × column: breaker "…" sits under a POLES header, not BREAKER
    p.11 equipment: column: volts "208" sits under a CIRCUIT header, not VOLTS [12 208 MCA 57.0 MOCP 60.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [13 120 MCA 15.0 MOCP 20.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [13 120 MCA 15.0 MOCP 20.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [13 120 MCA 15.0 MOCP 20.0]
    p.11 equipment: column: volts "208" sits under a CIRCUIT header, not VOLTS [14 208 MCA 20.0 MOCP 30.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [15 120 MCA 10.0 MOCP 20.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [15 120 MCA 10.0 MOCP 20.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [15 120 MCA 10.0 MOCP 20.0]
    p.11 equipment: column: volts "120" sits under a CIRCUIT header, not VOLTS [15 120 MCA 10.0 MOCP 20.0]
    p.13 circuit: column: breaker "20.0" sits under a PHASE header, not BREAKER [B ckt 1 BEER CLR LTS 20.0]
    p.13 circuit: column: breaker "20.0" sits under a PHASE header, not BREAKER [B ckt 3 GLYCOL POWER... 20.0]
    p.13 circuit: column: breaker "20.0" sits under a PHASE header, not BREAKER [EX PANEL 'A' ckt 1 EXISTING BOLLARDS 20.0]
    p.13 circuit: column: breaker "20.0" sits under a PHASE header, not BREAKER [EX PANEL 'A' ckt 3 LITES 20.0]
    p.13 circuit: column: breaker "20.0" sits under a PHASE header, not BREAKER [EX PANEL 'A' ckt 5 LITES 20.0]
    p.13 circuit: column: breaker "20.0" sits under a POLES header, not BREAKER [EX PANEL 'A' ckt 7 LITES 20.0]
Circuit incomplete (kept as cited, rest of the circuit numbers not found below): 3
    p.13 B ckt 82 (3 poles): the lines below don't hold the rest of the circuit numbers
    p.13 EX PANEL 'A' ckt 15 (3 poles): the lines below don't hold the rest of the circuit numbers
    p.13 EX PANEL 'A' ckt 40 (3 poles): the lines below don't hold the rest of the circuit numbers
No hand labels yet. Findings from the AI reading:
  must-fix 16 has no circuit
  must-fix 25 has no circuit
  must-fix 40 has no circuit
  must-fix 47 has no circuit
  must-fix 48 has no circuit
  must-fix 53 has no circuit
  must-fix 54 has no circuit
  check    Panel EX PANEL 'A' feeds EF-1, which isn't on the mechanical schedule
  check    Panel EX PANEL 'A' feeds EUH-1, which isn't on the mechanical schedule
  check    Panel EX PANEL 'A' feeds EUH-2, which isn't on the mechanical schedule
  check    Panel EX PANEL 'A' feeds KEF-1, which isn't on the mechanical schedule
  check    Panel EX PANEL 'A' feeds T1, which isn't on the mechanical schedule
  check    Panel C feeds WH-1, which isn't on the mechanical schedule
  check    Panel C feeds RCP-1, which isn't on the mechanical schedule
  check    No circuit names 2; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 3; panel B circuit 7-9 "GLYCOL POWER..." may feed it
  check    No circuit names 3.1; panel B circuit 7-9 "GLYCOL POWER..." may feed it
  check    No circuit names 5.1; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 5.2; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 6; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 8.1; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 8.2; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 10.1; panel B circuit 19 "FREEZER..." may feed it
  check    No circuit names 10.2; panel B circuit 19 "FREEZER..." may feed it
  check    No circuit names 18; panel B circuit 59 "HEATED CABINET" may feed it
  check    No circuit names 19; panel B circuit 63 "WORKTOP REF" may feed it
  check    No circuit names 21; panel B circuit 67 "SALAD TOP REF" may feed it
  check    No circuit names 22; panel B circuit 59 "HEATED CABINET" may feed it
  check    No circuit names 24; panel B circuit 79 "EXHAUST HOOD" may feed it
  check    No circuit names 26; panel B circuit 8 "FRYER" may feed it
  check    No circuit names 27; panel B circuit 24 "DUMP STATION" may feed it
  check    No circuit names 29; panel B circuit 28 "GRIDDLE" may feed it
  check    No circuit names 32; panel B circuit 32 "4 BURNER RANGE" may feed it
  check    No circuit names 33; panel B circuit 36 "COMBI-OVEN" may feed it
  check    No circuit names 34; panel B circuit 59 "HEATED CABINET" may feed it
  check    No circuit names 35; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 36; panel B circuit 50 "CHURRO WARMER" may feed it
  check    No circuit names 49; panel B circuit 11 "BEER COOLER..." may feed it
  check    No circuit names 51; panel B circuit 72 "MONITOR" may feed it

Total this run: 60102 input + 25386 output tokens, $0.75
```

## Spot-check (added 2026-12-03)

15 of the 131 kept rows (seed 20261203; 3 equipment rows on E1.00, 12 circuits on E4.00) were marked **15/15 correct** in
SPOTCHECK-hoffman.md (git-ignored). Each mark reads "checked on rendered sheet by Claude, 2026-12-03".
Two notes from the marks: "BEER COOLER..." and "RECEPT -..." are truncated on the sheet itself; tags 21 and 22 appear on more
than one row with identical values, and the kept box is the first.

**What 15/15 measures: precision of kept rows, not recall.** On E1.00 the model returned 87 equipment rows under 36 distinct tags.
The reader kept 32: 9 rows were rejected (every row of tags 12, 13, 14 and 15), and 46 were dropped because `verifyReading`
keeps only the first row per tag and this schedule repeats tags (several identical items, each on its own circuit; 87 = 32 + 9 + 46).
Tags with dropped rows: 6 (1), 16 (1), 18 (1), 19 (1), 21 (1), 22 (3), 26 (3), 34 (2), 35 (1), 36 (1), 47 (2), 48 (3), 49 (1),
51 (1), 53 (23 of its 24 rows) and 54 (1). Tag 6 is two different items, "WALK-IN COOLER LIGHTS & HEATER" and "WALK-IN FREEZER
LIGHTS & HEATER"; only the first was kept, so the freezer item is missing from everything below. (Tag 13 is also two different
items, but all its rows were rejected.) Not fixed yet.

## Findings and where each comes from (39, none confirmed)

This set has no mechanical schedule. The E1.00 equipment schedule's tags are item numbers, and its own panel and circuit columns
are not read by the coordination check, which matches equipment to circuits by tag. All 39 findings come from that tag-based matching.

- **7 "has no circuit" (16, 25, 40, 47, 48, 53, 54):** no panel circuit description contains the item number. Tag-based matching.
  Dropped rows do not change the finding, but each stands for every row of its tag (53, POS, is 24 rows).
- **25 "possible match" (2, 3, 3.1, 5.1, 5.2, 6, 8.1, 8.2, 10.1, 10.2, 18, 19, 21, 22, 24, 26, 27, 29, 32, 33, 34, 35, 36, 49, 51):**
  an item number matched to one panel circuit by description words. Tag-based matching. For the 11 of these tags with dropped
  rows (6, 18, 19, 21, 22, 26, 34, 35, 36, 49, 51), only the first row's item enters, so at most one circuit is suggested for items
  on several circuits (e.g. 21 on B 67 and B 69), and tag 6's freezer item is not considered at all.
- **7 "feeds X, which isn't on the mechanical schedule" (EF-1, EUH-1, EUH-2, KEF-1, T1 on EX PANEL 'A'; WH-1, RCP-1 on C):**
  tag-based matching against a set with no mechanical schedule; none of the 87 rows the model returned carries these tags.
  Not caused by dropped rows.
- Rejected rows (tags 12, 13, 14, 15) produce no findings: those items never enter the check.
