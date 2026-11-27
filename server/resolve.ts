import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ReadingSchema, ResolveRequestSchema, SYSTEM_PROMPT, userPrompt, validateReading, type Reading } from '../src/llm/suggestion.ts';

/** Server side of "Ask Reviewer": runs where the API key lives, never in the browser. */
export async function handleResolve(body: unknown): Promise<{ status: number; json: unknown }> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { status: 503, json: { error: 'Reviewer suggestions are turned off on this deployment.' } };
  }
  const req = ResolveRequestSchema.safeParse(body);
  if (!req.success) return { status: 400, json: { error: 'Malformed request.' } };
  const client = new Anthropic();
  try {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt(req.data) }],
      output_config: { effort: 'medium', format: zodOutputFormat(ReadingSchema) },
    });
    if (response.stop_reason === 'refusal') {
      const reading: Reading = { status: 'undetermined', rationale: 'No reading returned. Decide this one by hand.' };
      return { status: 200, json: reading };
    }
    return { status: 200, json: validateReading(response.parsed_output, req.data) };
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return { status: 429, json: { error: 'Rate limited. Try again in a minute.' } };
    if (err instanceof Anthropic.APIError) return { status: 502, json: { error: `Request failed (${err.status ?? 'network'}).` } };
    throw err;
  }
}
