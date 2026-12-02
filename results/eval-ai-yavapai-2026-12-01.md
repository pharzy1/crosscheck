# AI schedule reader: Yavapai County HVAC Upgrades, Fair Street

Run 2026-12-01, model claude-opus-5-5 (effort medium), Yavapai only. Prompt, verifier and labels unchanged from 61629c4.
The one code change for this run: `server/extract.ts` streams the request (`messages.stream(...).finalMessage()`), because the SDK
refuses a non-streaming call with max_tokens 32000 before sending it; the same model, prompt, schema, effort and max_tokens.

## Eval output, verbatim (`node --env-file-if-exists=.env.local scripts/eval-ai.ts yavapai-fair-street`)

```
.env.local not found. Continuing without it.

=== yavapai-fair-street: 39 sheets, 5 sent to the model (4, 24, 25, 34, 35)
Usage this run: 137332 input + 24739 output tokens = $1.04 at $4/$20 per million (cached pages free)
  p.4 M2.00: model returned 72 equipment rows, 0 circuits; kept 72 + 0; rejected 0; column unverified 0; usage 23883 in / 9008 out
  p.24 E0.00: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 48989 in / 18 out
  p.25 E0.01: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 13808 in / 18 out
  p.34 E6.00: model returned 71 equipment rows, 0 circuits; kept 71 + 0; rejected 0; column unverified 0; usage 29764 in / 9168 out
  p.35 E7.00: model returned 0 equipment rows, 69 circuits; kept 0 + 69; rejected 0; column unverified 0; usage 20888 in / 6527 out
Layout reader for comparison: 72 units, 88 circuits
Rejected cells: 0
Mechanical equipment schedule (M2.00):
  units 72/72 found, 72/72 all fields correct; volts 72, phase 72, MCA 72, MOCP 72 of 72; 0 extra
Panel schedules:
  circuits 69/87 found; breaker 58, poles 69, circuit number 27 of 69; 0 extra
Electrical connection schedule (E6.00):
  rows 71/71 found; Description 71, Location 71, Voltage 71, Phases 71, MCA 71, MOCP 71, Disc/Fuse/Poles 71 of 71; 0 extra
  not scored (no field in the reader's schema): VA, HP, kVA, Conduit, Wire, Circuit, Notes
Findings (equipment vs panel schedules): 8/8 reproduced, 0 not in the labelled answer
Findings (three schedules, without circuit numbers on either side): 5/22 reproduced, 0 not in the labelled answer
Differences from the labels (first 25 of 29):
  - P: AC1A SHUNT TRIP RELAY got 40 A/1P, expected 20 A/1P
  - P: missed AC1A 17-19-21 SPARE
  - P: missed AC1A 18-20-22 SPARE
  - P: missed AC1A 25-27-29 SPARE
  - P: missed AC1A 42-44-46 SPARE
  - P: missed AC1A 43 SPARE
  - P: AC2A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: AC2A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: AC2A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: missed AC2A 17-19-21 SPARE
  - P: AC2A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: missed AC2A 25-27-29 SPARE
  - P: missed AC2A 39 SPARE
  - P: missed AC2A 40-42 SPARE
  - P: missed AC2A 41 SPARE
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: missed AC3A 10-12-14 SPARE
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: missed AC3A 17-19-21 SPARE
  - P: missed AC3A 18-20-22 SPARE
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: AC3A SHUNT TRIP RELAY got 20 A/1P, expected 40 A/1P
  - P: missed AC3A 25-27-29 SPARE

Total this run: 137332 input + 24739 output tokens, $1.04
```

## Every wrong or missed value

Values the model returned: none wrong. M2.00 72/72 units and E6.00 71/71 rows match the labels in every scored field;
every E7.00 circuit it returned has the labelled description, breaker and poles when matched by panel and circuit number.

**Missed rows (18), all SPARE: not a model failure.** The prompt says "Skip SPARE, SPACE and blank rows"; the labels include them.
- p.35 E7.00 AC1A: 17-19-21 (40 A/3P), 18-20-22 (40 A/3P), 25-27-29 (20 A/3P), 42-44-46 (40 A/3P), 43 (20 A/1P)
- p.35 E7.00 AC2A: 17-19-21 (40 A/3P), 25-27-29 (40 A/3P), 39 (20 A/1P), 40-42 (20 A/2P), 41 (20 A/1P)
- p.35 E7.00 AC3A: 10-12-14 (40 A/3P), 17-19-21 (40 A/3P), 18-20-22 (40 A/3P), 25-27-29 (40 A/3P), 37 (20 A/1P)
- p.35 E7.00 DPRA: 16 (400 A/3P), 17 (110 A/3P), 18 (80 A/3P)

**Incomplete circuit numbers (23): model misread, passed by the verifier.** On every multi-pole circuit the model returned only the
first circuit number's word ID; the verifier checks that a word sits in the right row and column, not that the cell is complete.
- p.35 E7.00 AC1A: 1 for 1-3-5, 2 for 2-4-6, 9 for 9-11-13, 10 for 10-12-14, 26 for 26-28, 30 for 30-32, 33 for 33-35, 34 for 34-36, 37 for 37-39
- p.35 E7.00 AC2A: 1 for 1-3-5, 2 for 2-4-6, 9 for 9-11-13, 10 for 10-12, 14 for 14-16, 18 for 18-20, 32 for 32-34, 36 for 36-38
- p.35 E7.00 AC3A: 1 for 1-3-5, 2 for 2-4-6, 9 for 9-11-13, 26 for 26-28, 33 for 33-35, 39 for 39-41

**Scorer artifacts in eval-ai.ts (not reading errors):**
- The 8 "SHUNT TRIP RELAY got X, expected Y" lines: panel circuits are matched by panel + description, and each panel has 5-7
  circuits named SHUNT TRIP RELAY, so they are paired with the wrong circuit. Matched by circuit number, all are correct
  (breaker is 69/69 of the circuits found, not 58; the circuit-number score of 27 is affected the same way, the true count is 46/69).
- Three-schedule findings 5/22: the labelled side keeps E6.00's Circuit column, the AI side has no circuit field, so every
  finding that needs an E6.00 circuit number (16 connection_vs_panel, 1 circuit_mismatch) cannot match. The output line says
  "without circuit numbers on either side", which is not what the code does. The 5 findings that need no circuit number all reproduce.

Rejected cells: 0. Column unverified: 0. Label errors: none found.

## Re-scored from the cache after fixing the scorer (2026-12-02, $0.00, no model calls)

Two scorer fixes in `scripts/eval-ai.ts`; prompt, verifier, labels and the cached model responses unchanged:
- Panel circuits are matched by panel and first circuit number, not by description (descriptions repeat within a panel).
  Description is now scored as a field, the circuit number is scored as the full number, and SPARE/SPACE rows are counted apart.
- The three-schedule comparison blanks E6.00's Circuit column on the label side as well, and reports separately how many
  findings from the full labels need that column. All differences are printed, not the first 25.

```
.env.local not found. Continuing without it.

=== yavapai-fair-street: 39 sheets, 5 sent to the model (4, 24, 25, 34, 35)
Usage this run: 0 input + 0 output tokens = $0.00 at $4/$20 per million (cached pages free)
  p.4 M2.00: model returned 72 equipment rows, 0 circuits; kept 72 + 0; rejected 0; column unverified 0; usage 23883 in / 9008 out (cached, not billed this run)
  p.24 E0.00: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 48989 in / 18 out (cached, not billed this run)
  p.25 E0.01: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 13808 in / 18 out (cached, not billed this run)
  p.34 E6.00: model returned 71 equipment rows, 0 circuits; kept 71 + 0; rejected 0; column unverified 0; usage 29764 in / 9168 out (cached, not billed this run)
  p.35 E7.00: model returned 0 equipment rows, 69 circuits; kept 0 + 69; rejected 0; column unverified 0; usage 20888 in / 6527 out (cached, not billed this run)
Layout reader for comparison: 72 units, 88 circuits
Rejected cells: 0
Mechanical equipment schedule (M2.00):
  units 72/72 found, 72/72 all fields correct; volts 72, phase 72, MCA 72, MOCP 72 of 72; 0 extra
Panel schedules (matched by panel and first circuit number):
  circuits 69/87 found (69/69 not counting 18 SPARE/SPACE rows, which the prompt says to skip); description 69, breaker 69, poles 69, full circuit number 46 of 69; 0 extra
Electrical connection schedule (E6.00):
  rows 71/71 found; Description 71, Location 71, Voltage 71, Phases 71, MCA 71, MOCP 71, Disc/Fuse/Poles 71 of 71; 0 extra
  not scored (no field in the reader's schema): VA, HP, kVA, Conduit, Wire, Circuit, Notes
Findings (equipment vs panel schedules): 8/8 reproduced, 0 not in the labelled answer
Findings (three schedules, E6.00 circuit numbers left out on both sides): 5/5 reproduced, 0 not in the labelled answer
  out of reach of this reader: 17 of the 22 findings from the full labels need E6.00's Circuit column, which the reader's schema has no field for
Differences from the labels (41):
  - P: AC1A circuit number got 1, expected 1-3-5
  - P: AC1A circuit number got 2, expected 2-4-6
  - P: AC1A circuit number got 9, expected 9-11-13
  - P: AC1A circuit number got 10, expected 10-12-14
  - P: missed AC1A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 18-20-22 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC1A circuit number got 26, expected 26-28
  - P: AC1A circuit number got 30, expected 30-32
  - P: AC1A circuit number got 33, expected 33-35
  - P: AC1A circuit number got 34, expected 34-36
  - P: AC1A circuit number got 37, expected 37-39
  - P: missed AC1A 42-44-46 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 43 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC2A circuit number got 1, expected 1-3-5
  - P: AC2A circuit number got 2, expected 2-4-6
  - P: AC2A circuit number got 9, expected 9-11-13
  - P: AC2A circuit number got 10, expected 10-12
  - P: AC2A circuit number got 14, expected 14-16
  - P: missed AC2A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC2A circuit number got 18, expected 18-20
  - P: missed AC2A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC2A circuit number got 32, expected 32-34
  - P: AC2A circuit number got 36, expected 36-38
  - P: missed AC2A 39 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 40-42 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 41 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC3A circuit number got 1, expected 1-3-5
  - P: AC3A circuit number got 2, expected 2-4-6
  - P: AC3A circuit number got 9, expected 9-11-13
  - P: missed AC3A 10-12-14 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 18-20-22 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC3A circuit number got 26, expected 26-28
  - P: AC3A circuit number got 33, expected 33-35
  - P: missed AC3A 37 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: AC3A circuit number got 39, expected 39-41
  - P: missed DPRA 16 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed DPRA 17 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed DPRA 18 SPARE (the prompt says to skip SPARE and SPACE rows)

Total this run: 0 input + 0 output tokens, $0.00
```

## After circuit-number fix (post-hoc, same set)

Not a blind result: the fix was written after seeing this run's failures, and is scored on the same Yavapai answers
(2026-12-02, $0.00, no model calls). The blind result above is unchanged.

What changed (prompt, verifier checks and labels unchanged):
- `src/core/aiTables.ts`: a multi-pole circuit cited by its first number only is completed from the sheet's own words.
  The step is inferred per column from that column's circuit numbers (2 on AC1A's left side, 1 on switchboard DPRA); each added
  number must sit on the next line of the same column with only dashes or nothing under the row's description, breaker and poles.
  A switchboard row (next line is its own row) is kept as cited; a continuation that stops short is kept and listed as incomplete.
- Cache key now includes the model and system prompt (`scripts/eval-ai.ts`). The five cached answers were renamed to the new key:
  the model and system prompt are unchanged since this run (`src/llm/extract.ts` last changed in 49ba23c).

Effect on what Crosscheck reports: findings, finding titles, RFI subjects and three-schedule findings are identical before and
after; only the circuit text inside details, evidence and RFI questions changes (e.g. "AC1A circuit 1" becomes "AC1A circuit 1-3-5").

```
.env.local not found. Continuing without it.

=== yavapai-fair-street: 39 sheets, 5 sent to the model (4, 24, 25, 34, 35)
Usage this run: 0 input + 0 output tokens = $0.00 at $4/$20 per million (cached pages free)
  p.4 M2.00: model returned 72 equipment rows, 0 circuits; kept 72 + 0; rejected 0; column unverified 0; usage 23883 in / 9008 out (cached, not billed this run)
  p.24 E0.00: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 48989 in / 18 out (cached, not billed this run)
  p.25 E0.01: model returned 0 equipment rows, 0 circuits; kept 0 + 0; rejected 0; column unverified 0; usage 13808 in / 18 out (cached, not billed this run)
  p.34 E6.00: model returned 71 equipment rows, 0 circuits; kept 71 + 0; rejected 0; column unverified 0; usage 29764 in / 9168 out (cached, not billed this run)
  p.35 E7.00: model returned 0 equipment rows, 69 circuits; kept 0 + 69; rejected 0; column unverified 0; usage 20888 in / 6527 out (cached, not billed this run)
Layout reader for comparison: 72 units, 88 circuits
Rejected cells: 0
Circuit incomplete (kept as cited, rest of the circuit numbers not found below): 0
Mechanical equipment schedule (M2.00):
  units 72/72 found, 72/72 all fields correct; volts 72, phase 72, MCA 72, MOCP 72 of 72; 0 extra
Panel schedules (matched by panel and first circuit number):
  circuits 69/87 found (69/69 not counting 18 SPARE/SPACE rows, which the prompt says to skip); description 69, breaker 69, poles 69, full circuit number 69 of 69; 0 extra
Electrical connection schedule (E6.00):
  rows 71/71 found; Description 71, Location 71, Voltage 71, Phases 71, MCA 71, MOCP 71, Disc/Fuse/Poles 71 of 71; 0 extra
  not scored (no field in the reader's schema): VA, HP, kVA, Conduit, Wire, Circuit, Notes
Findings (equipment vs panel schedules): 8/8 reproduced, 0 not in the labelled answer
Findings (three schedules, E6.00 circuit numbers left out on both sides): 5/5 reproduced, 0 not in the labelled answer
  out of reach of this reader: 17 of the 22 findings from the full labels need E6.00's Circuit column, which the reader's schema has no field for
Differences from the labels (18):
  - P: missed AC1A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 18-20-22 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 42-44-46 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC1A 43 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 39 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 40-42 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC2A 41 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 10-12-14 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 17-19-21 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 18-20-22 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 25-27-29 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed AC3A 37 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed DPRA 16 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed DPRA 17 SPARE (the prompt says to skip SPARE and SPACE rows)
  - P: missed DPRA 18 SPARE (the prompt says to skip SPARE and SPACE rows)

Total this run: 0 input + 0 output tokens, $0.00
```
