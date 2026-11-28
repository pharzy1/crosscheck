/** Serverless entry for the AI schedule reader (Web Request/Response signature, e.g. Vercel). */
export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'The AI schedule reader is off on this deployment.' }, { status: 503 });
  }
  const text = await request.text();
  if (text.length > 512 * 1024) return Response.json({ error: 'Page too large.' }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'Malformed request.' }, { status: 400 });
  }
  const { handleExtract } = await import('../server/extract.ts');
  const out = await handleExtract(body);
  return Response.json(out.json, { status: out.status });
}
