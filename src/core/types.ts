/** Where a fact came from, so every finding can show both documents side by side. */
export interface SourceRef {
  /** Document the fact came from, e.g. "M-601 Mechanical equipment schedule" or "Section 26 28 16". */
  document: string;
  /** Where in that document: a schedule row, a panel circuit, or a page and paragraph. */
  location: string;
  /** The row or sentence as written. */
  text: string;
}

/** One row of the mechanical equipment schedule. */
export interface Equipment {
  tag: string;
  description: string;
  areaServed: string;
  /** Nameplate voltage as written, e.g. "460", "208/230", "115". */
  voltsText: string;
  phase: 1 | 3;
  /** Minimum circuit ampacity; null when the schedule doesn't give one (e.g. a unit rated only in kW). */
  mca: number | null;
  mocp: number | null;
  rating: string;
  disconnect: 'separate' | 'unit-mounted' | 'unknown';
  remarks: string;
  source: SourceRef;
}

/** A panel's distribution system, e.g. 480Y/277 V three-phase four-wire. */
export interface PanelSystem {
  lineToLine: number;
  lineToNeutral: number | null;
  phases: 1 | 3;
}

/** One branch circuit on a panel schedule. */
export interface Circuit {
  panel: string;
  sheet: string;
  system: PanelSystem;
  systemText: string;
  circuit: string;
  description: string;
  /** Equipment tag the circuit names, when its description starts with one. */
  tag: string | null;
  /** Every tag the circuit names: VRF fan coils are often grouped, "FC-D-6, FC-D-7, FC-E-3". */
  tags: string[];
  breaker: number;
  poles: 1 | 2 | 3;
  wireText: string;
  /** Phase conductor size, e.g. "#10" or "4/0" or "250 kcmil". */
  conductor: string | null;
  source: SourceRef;
}

export type Severity = 'must-fix' | 'check' | 'info';

export type FindingCode =
  | 'unfed_equipment'
  | 'orphan_circuit'
  | 'tag_variant'
  | 'voltage_mismatch'
  | 'phase_mismatch'
  | 'breaker_exceeds_mocp'
  | 'breaker_below_mca'
  | 'conductor_undersized'
  | 'conductor_unknown'
  | 'shared_breaker_exceeds_mocp'
  | 'possible_match'
  | 'no_panel_schedules'
  | 'grouped_fused'
  | 'reused_branch_circuit';

export interface Finding {
  id: string;
  code: FindingCode;
  severity: Severity;
  tag: string;
  title: string;
  detail: string;
  /** The schedule row and the panel circuit (or spec text) the finding rests on. */
  evidence: SourceRef[];
  /** Other tags the finding is about, e.g. the likely same unit under another tag. */
  related?: string[];
  /** Phrases quoted from the sheets that the finding also rests on (schedule notes, column headers). */
  quotes?: SheetText[];
  /** Panel circuits the finding is about ("AC1A 1-3-5"). */
  circuits?: string[];
}

/** One equipment item with what each document says about it. */
export interface CoordinationRow {
  tag: string;
  equipment: Equipment | null;
  circuit: Circuit | null;
  findings: Finding[];
}

export type Division = '22' | '23' | '26' | '27' | '28' | 'others';
export type Role = 'furnish' | 'install' | 'wire';

export interface ResponsibilityClaim {
  item: string;
  role: Role;
  /** Who the sentence says carries it. */
  party: Division;
  /** Division of the section that says so. */
  sectionDivision: Division;
  qualifier: string | null;
  /** The words in the sentence that make the claim, e.g. "furnished and installed by Division 26". */
  phrase: string;
  source: SourceRef;
  /** For claims read from drawing notes: the party as written ("FAN COIL MANUFACTURER"). */
  partyLabel?: string;
  /** For claims read from drawing notes: where each quoted phrase sits on the sheet. */
  at?: ClaimLocation;
}

/** A quoted phrase on a drawing sheet: its exact text and its box, in PDF points from the top-left. */
export interface SheetQuote {
  label: 'item' | 'role' | 'party' | 'sentence';
  text: string;
  box: { page: number; x0: number; x1: number; top: number; bottom: number };
}

export interface ClaimLocation {
  page: number;
  sheet: string;
  quotes: SheetQuote[];
  /** Set when the party isn't named in the sentence but implied by the sheet, e.g. "imperative on electrical sheet E6.00". */
  implied: string | null;
  /** Which of the loaded PDFs the sheet is in (set by the app when several are loaded). */
  doc?: number;
  /** Set when the claim comes from a clause covering a whole class of items ("ALL MOTORS AND CONTROLS"), not from a note naming this item. */
  general?: boolean;
  /** Set for items the sheet calls factory-provided ("PROVIDE FACTORY MOTOR STARTERS"): internal to the unit, so never a scope gap. */
  factory?: boolean;
}

/** A quoted phrase together with the sheet it is on. */
export interface SheetText extends Omit<SheetQuote, 'label'> {
  sheet: string;
  /** What the quote is, e.g. "M0.00 note 34". */
  where: string;
  doc?: number;
  /** A whole schedule row (shown as context), not a cell or phrase the finding rests on. */
  row?: boolean;
}

/** A question the notes raise that isn't a cell of the grid: a responsibility no sheet assigns, or something to confirm. */
export interface NoteQuestion {
  key: string;
  kind: 'confirm' | 'not_assigned';
  severity: 'check' | 'info';
  subject: string;
  detail: string;
  quotes: SheetText[];
}

/** A trade named in the notes ("FIRE ALARM CONTRACTOR") that no note assigns any work to. */
export interface UndefinedParty {
  name: string;
  quote: SheetQuote;
  sheet: string;
  sentence: string;
  /** Interface items mentioned in the same note, if any. */
  items: string[];
  /** Other places the set shows this trade's work, e.g. a fire alarm legend entry for the item. */
  support?: SheetText[];
}

export type ResponsibilityStatus = 'consistent' | 'single-source' | 'gap' | 'overlap' | 'ambiguous' | 'conflict';

export interface ResponsibilityCell {
  item: string;
  role: Role;
  status: ResponsibilityStatus;
  claims: ResponsibilityClaim[];
  /** Plain explanation of what the claims add up to. */
  summary: string;
  /** 'info' when the item may not apply to this project (see `why`); such cells are not drafted as RFIs. */
  severity?: 'check' | 'info';
  why?: string;
  /** Other phrases on the sheets the cell rests on (e.g. airflow noted for a unit, and what puts it in scope). */
  evidence?: SheetText[];
}

/** A spec sentence that names a responsibility item but couldn't be read with confidence. */
export interface UnclearSentence {
  item: string;
  source: SourceRef;
  section: string;
  sectionDivision: Division;
}
