// The Anthropic SDK's zodOutputFormat helper takes Zod 4 schemas; zod 3.25 ships them at 'zod/v4'.
import { z } from 'zod/v4';
import type { Reading, ResolveRequest } from './request.ts';

export type { Reading, ResolveRequest } from './request.ts';
export { buildRequest } from './request.ts';

/**
 * "Ask Reviewer" for spec sentences the rule-based reader couldn't place:
 * the model reads one sentence and says who furnishes, installs or wires the
 * item, but every claim must quote the sentence word for word, and a person
 * accepts the reading before it enters the matrix.
 */

const DIVISIONS = ['22', '23', '26', '27', '28', 'others'] as const;

export const ReadingSchema = z.object({
  claims: z.array(
    z.object({
      role: z.enum(['furnish', 'install', 'wire']),
      party: z.enum(DIVISIONS),
      /** Copied character for character from the sentence. */
      quote: z.string(),
    }),
  ),
  /** True when the sentence does not say who carries the item. */
  undetermined: z.boolean(),
  rationale: z.string(),
});

export const ResolveRequestSchema = z.object({
  item: z.string().max(100),
  section: z.string().max(20),
  sectionDivision: z.enum(DIVISIONS),
  sentence: z.string().max(2000),
});


/** Accept a model reading only if every quote appears verbatim in the sentence. */
export function validateReading(raw: unknown, req: ResolveRequest): Reading {
  const parsed = ReadingSchema.safeParse(raw);
  if (!parsed.success) return { status: 'rejected', problems: ['The answer came back in the wrong shape.'] };
  const r = parsed.data;
  if (r.undetermined || r.claims.length === 0) return { status: 'undetermined', rationale: r.rationale };
  const problems = r.claims.filter((c) => !c.quote.trim() || !req.sentence.includes(c.quote)).map((c) => `“${c.quote}” isn't in the sentence.`);
  if (problems.length > 0) return { status: 'rejected', problems };
  return { status: 'read', claims: r.claims, rationale: r.rationale };
}

export const SYSTEM_PROMPT = `You read one sentence from a construction specification and say which division is responsible for furnishing, installing, or wiring a named item.

Divisions: 22 is plumbing, 23 is HVAC (the mechanical and controls contractors), 26 is electrical, 27 is communications, 28 is fire alarm. "This Division" or "this Section" means the division of the section the sentence comes from. Use "others" for the owner or unnamed parties.

Only report what the sentence states. If it asks trades to "coordinate" without saying who does the work, set undetermined to true and return no claims: an evaluator would rather send an RFI than rely on a guess.

For each claim, quote the exact words from the sentence that support it, character for character.`;

export function userPrompt(req: ResolveRequest): string {
  return `<item>${req.item}</item>\n<section division="${req.sectionDivision}">${req.section}</section>\n<sentence>${req.sentence}</sentence>`;
}
