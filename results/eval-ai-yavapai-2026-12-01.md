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
