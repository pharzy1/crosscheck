import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const MAX_BODY = 512 * 1024;

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/** Routes served from the dev and preview servers; each handler module is loaded only when a request arrives. */
const ROUTES: Record<string, { file: string; fn: string }> = {
  '/api/resolve': { file: 'resolve.ts', fn: 'handleResolve' },
  '/api/extract': { file: 'extract.ts', fn: 'handleExtract' },
};

function apiRoutes(): Plugin {
  let root = process.cwd();
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const route = ROUTES[req.url ?? ''];
    if (!route) return next();
    const send = (status: number, json: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(json));
    };
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });
    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      return send(400, { error: 'Malformed request.' });
    }
    try {
      // Imported at request time from the project root, so the config bundle never needs the SDK.
      const mod = (await import(/* @vite-ignore */ pathToFileURL(join(root, 'server', route.file)).href)) as Record<string, (body: unknown) => Promise<{ status: number; json: unknown }>>;
      const out = await mod[route.fn]!(body);
      send(out.status, out.json);
    } catch (e) {
      console.error(e);
      send(500, { error: 'The service failed. Check the server log.' });
    }
  };
  return {
    name: 'crosscheck-api',
    configResolved: (config) => {
      root = config.root;
    },
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  };
}

export default defineConfig(({ command, mode, isPreview }) => {
  // The build is the public GitHub Pages demo (https://pharzy1.github.io/crosscheck/): static, no server, so no AI calls.
  // `vite preview` serves that build the same way, without the API routes. `vite` (dev) keeps them.
  const pages = command === 'build' || !!isPreview;
  // Server-side secrets from .env.local (never exposed to the browser: no VITE_ prefix).
  const env = loadEnv(mode, process.cwd(), '');
  if (!pages && env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  return {
    base: pages ? '/crosscheck/' : '/',
    define: { __STATIC_DEMO__: JSON.stringify(pages) },
    plugins: pages ? [react()] : [react(), apiRoutes()],
  };
});
