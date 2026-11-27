import type { Division, Role, UnclearSentence } from '../core/types.ts';

/** Browser-side shapes for "Ask Reviewer", kept free of zod so the schema stays on the server. */
export interface ResolveRequest {
  item: string;
  section: string;
  sectionDivision: Division;
  sentence: string;
}

export type Reading =
  | { status: 'read'; claims: { role: Role; party: Division; quote: string }[]; rationale: string }
  | { status: 'undetermined'; rationale: string }
  | { status: 'rejected'; problems: string[] };

export function buildRequest(u: UnclearSentence): ResolveRequest {
  return { item: u.item, section: u.section, sectionDivision: u.sectionDivision, sentence: u.source.text };
}
