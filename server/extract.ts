import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { EXTRACT_MODEL, EXTRACT_SYSTEM, ExtractRequestSchema, PageReadingSchema } from '../src/llm/extract.ts';

/**
 * Server side of the AI schedule reader. The model returns word IDs only;
 * the browser rebuilds and verifies every value against the PDF before use.
 */
export async function handleExtract(body: unknown): Promise<{ status: number; json: unknown }> {
  const req = ExtractRequestSchema.safeParse(body);
  if (!req.success) return { status: 400, json: { error: 'Malformed request.' } };
  let client: Anthropic;
  try {
    client = new Anthropic();
  } catch {
    return { status: 503, json: { error: 'The AI schedule reader is off on this deployment (no Anthropic credentials).' } };
  }
  try {
    // Streamed: the SDK refuses a non-streaming call this large (it may run past 10 minutes).
    const response = await client.messages
      .stream({
        model: EXTRACT_MODEL,
        max_tokens: 32000,
        system: EXTRACT_SYSTEM,
        messages: [{ role: 'user', content: req.data.page }],
        output_config: { effort: 'medium', format: zodOutputFormat(PageReadingSchema) },
      })
      .finalMessage();
    const usage = { input: response.usage.input_tokens, output: response.usage.output_tokens };
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return { status: 200, json: { reading: { equipment: [], circuits: [] }, usage, note: `No reading returned (${response.stop_reason}).` } };
    }
    return { status: 200, json: { reading: response.parsed_output, usage } };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { status: 503, json: { error: 'The AI schedule reader is off: the Anthropic credentials were rejected.' } };
    if (err instanceof Anthropic.RateLimitError) return { status: 429, json: { error: 'Rate limited. Try again in a minute.' } };
    if (err instanceof Anthropic.APIError) return { status: 502, json: { error: `Request failed (${err.status ?? 'network'}).` } };
    // No credentials configured: the client fails before any request is sent.
    if (err instanceof Anthropic.AnthropicError) return { status: 503, json: { error: 'The AI schedule reader is off: no Anthropic credentials on this server.' } };
    throw err;
  }
}
