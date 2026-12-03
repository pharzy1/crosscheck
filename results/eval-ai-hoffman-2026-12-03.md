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
