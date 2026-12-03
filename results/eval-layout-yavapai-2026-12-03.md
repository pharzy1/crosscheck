# Layout reader: Yavapai County HVAC Upgrades, Fair Street

Run 2026-12-03 at f6aec2e, `node scripts/eval.ts` (no model calls). Scored against the hand transcriptions in tests/fixtures.

```
Yavapai County HVAC Upgrades, Fair Street (public bid set, 39 sheets)
  read 8 schedules in 21 ms
  units     72/72 match the hand transcription (volts, phase, MCA, MOCP)
  circuits  30/30 equipment circuits match (breaker, poles)
  findings  8/8 match the findings from the transcription
    conflict CU-D2 breaker 110 A exceeds its 100 A MOCP
    conflict FC-E-7 has no circuit
    conflict BCC-F-4 has no circuit
    verify   Confirm the manufacturer's installation instructions allow these units on a shared 40 A breaker (10 circuits; units rated 15 A MOCP)
    verify   Panel AC1A feeds FC-D-8, which isn't on the mechanical schedule
    verify   Panel AC1A feeds BCC-D-5, which isn't on the mechanical schedule
    verify   No circuit names VFD-1; panel DPRA circuit 20 "HEAT EXCHANGER EXHAUST/SUPPLY FANS" may feed it
    note     Panel AC1A calls BCC-D-2 "BCC-D--2"

  New: E6.00 Mechanical Equipment Connection Schedule (layout reader)
  rows      71/71 match the hand transcription exactly (every column but KW, which is blacked out on the sheet)
  new findings, M2.00 vs E6.00 vs E7.00 (6 to verify, 17 note)
    verify   CU-D1: M2.00 and E6.00 disagree on MCA
    verify   CU-D2: M2.00 and E6.00 disagree on MCA and MOCP
    verify   FC-D-8: on E6.00 but not on the mechanical equipment schedule
    verify   FC-E-7: on M2.00 but not on E6.00
    verify   VFD-1: on M2.00 but not on E6.00
    verify   BCC-F-4: E6.00 puts it on AC1A 30-32, which E7.00 labels without it
    note     AC3A 26-28: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC2A 10-12: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC2A 14-16: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC2A 18-20: E6.00 gives 2 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC1A 26-28: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC1A 30-32: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 20 A breaker
    note     AC3A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC3A 9-11-13: E6.00 gives 5 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC2A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC3A 2-4-6: E6.00 gives 5 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC2A 9-11-13: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC2A 2-4-6: E6.00 gives 6 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC1A 10-12-14: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC1A 2-4-6: E6.00 gives 3 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC1A 1-3-5: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     AC1A 9-11-13: E6.00 gives 4 units MOCP 15 A; E7.00 shows a 40 A breaker
    note     Conductors: 71 units checked against E6.00's wire sizes; none below its MCA

  With E6.00 and its notes (as the app reads the set): 18 findings
    conflict CU-D2 breaker 110 A exceeds its 100 A MOCP
    conflict FC-E-7 has no circuit
    conflict BCC-F-4 has no circuit
    verify   Ten new HVAC loads reuse existing branch circuits whose conductor size and condition aren't shown
    verify   Panel AC1A feeds FC-D-8, which isn't on the mechanical schedule
    verify   Panel AC1A feeds BCC-D-5, which isn't on the mechanical schedule
    verify   No circuit names VFD-1; panel DPRA circuit 20 "HEAT EXCHANGER EXHAUST/SUPPLY FANS" may feed it
    note     Panel AC1A calls BCC-D-2 "BCC-D--2"
    note     Panel AC3A circuit 1-3-5: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
    note     Panel AC3A circuit 9-11-13: 40 A breaker, 5 units, each with its own fused disconnect (30/15/3)
    note     Panel AC2A circuit 1-3-5: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
    note     Panel AC3A circuit 2-4-6: 40 A breaker, 5 units, each with its own fused disconnect (30/15/3)
    note     Panel AC2A circuit 9-11-13: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
    note     Panel AC2A circuit 2-4-6: 40 A breaker, 6 units, each with its own fused disconnect (30/15/3)
    note     Panel AC1A circuit 10-12-14: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
    note     Panel AC1A circuit 2-4-6: 40 A breaker, 3 units, each with its own fused disconnect (30/15/3)
    note     Panel AC1A circuit 1-3-5: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
    note     Panel AC1A circuit 9-11-13: 40 A breaker, 4 units, each with its own fused disconnect (30/15/3)
  RFIs: 9 (one per issue, ranked)
    RFI-001 [tier 1] CU-D electrical data differs between M2.00 and E6.00 (both chassis)
    RFI-002 [tier 1] FC-E-7 / FC-D-8: likely one unit under 2 tags (4 findings across M2.00, E7.00, E6.00)
    RFI-003 [tier 1] BCC-F-4 / BCC-D-5: likely one unit under 2 tags (3 findings across M2.00, E7.00, E6.00)
    RFI-004 [tier 1] VFD-1: circuit not identified on the panel schedules (2 findings across M2.00, E7.00)
    RFI-005 [tier 1] Ten new HVAC loads reuse existing branch circuits whose conductor size and condition aren't shown
    RFI-006 [tier 2] Duct smoke detectors: ambiguous, both trades may price it (install); the 2,000 CFM note may apply to HX-1; fire alarm contractor named, scope not defined
    RFI-007 [tier 2] Smoke detectors testing: responsibility not assigned (candidate RFI)
    RFI-008 [tier 2] VRF communication wiring: confirm it is in the Division 26 control wiring (candidate RFI)
    RFI-009 [tier 3] BCC-D-2: tag written differently on the panel schedule
exit 0
```
