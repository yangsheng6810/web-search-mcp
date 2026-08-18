// Department web-search MCP gateway.
//
// One HTTP endpoint (/mcp) — `createMcpHandler` serves BOTH 2025-era (legacy
// HTTP+SSE-equivalent) and 2026-era (Streamable HTTP) clients from the same
// factory, so Chatbox / OpenCode / Claude Code / vscode-remote opencode all
// connect by pointing at the same URL.
//
// Tools:
//   - web_search(query, engine?)  → JSON list of {title, url, snippet}
//   - read_webpage(url)          → title + main text (login/SSO handled by the shared browser session)
//
// All searches run in the shared, logged-in Chrome profile (BROWSER_PROFILE_DIR),
// seeded once via `npm run login`.

import 'dotenv/config';
import {
  createMcpExpressApp,
  requireBearerAuth,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type McpServerFactory,
} from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { webSearch, readWebpage } from './tools.js';

const PORT = Number(process.env.PORT ?? '8787');
const HOST = process.env.HOST ?? '127.0.0.1';
const TOKEN = process.env.GATEWAY_TOKEN ?? '';
const allowedHosts = process.env.ALLOWED_HOSTS
  ? process.env.ALLOWED_HOSTS.split(',').map((s) => s.trim()).filter(Boolean)
  : undefined;

const buildServer: McpServerFactory = () => {
  const server = new McpServer({
    name: 'dept-web-search',
    version: '0.1.0',
  });

  server.registerTool(
    'web_search',
    {
      description:
        'Search the web / intranet via the department shared browser session ' +
        '(shared service account already logged in — no per-user login). ' +
        'Returns JSON: {query, count, results:[{title,url,snippet}]}. ' +
        'Optional engine overrides the configured SEARCH_ENGINE for this call.',
      inputSchema: z.object({
        query: z.string().min(1).describe('Search query'),
        engine: z
          .string()
          .optional()
          .describe('bing | google | duck | custom (overrides default)'),
      }),
    },
    async (args) => {
      const hits = await webSearch(args.query, args.engine);
      const text =
        hits.length > 0
          ? hits
              .map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`)
              .join('\n\n')
          : '(no results)';
      return {
        content: [
          { type: 'text', text },
          {
            type: 'text',
            text: JSON.stringify(
              { query: args.query, count: hits.length, results: hits },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    'read_webpage',
    {
      description:
        'Fetch a URL and return its title + main text (truncated to 20k chars), ' +
        'using the shared browser session so login/SSO/consent walls are handled.',
      inputSchema: z.object({
        url: z.string().min(1).describe('Absolute URL to read'),
      }),
    },
    async (args) => {
      const d = await readWebpage(args.url);
      return { content: [{ type: 'text', text: `# ${d.title}\nURL: ${d.url}\n\n${d.text}` }] };
    },
  );

  return server;
};

const handler = createMcpHandler(buildServer);
const node = toNodeHandler(handler);

const app = createMcpExpressApp({
  host: HOST,
  ...(allowedHosts ? { allowedHosts } : {}),
});

if (TOKEN) {
  const verifier: OAuthTokenVerifier = {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      if (token !== TOKEN) {
        throw new OAuthError(OAuthErrorCode.InvalidToken, 'unknown token');
      }
      return {
        token,
        clientId: 'dept',
        scopes: ['mcp'],
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      };
    },
  };
  const auth = requireBearerAuth({ verifier, requiredScopes: ['mcp'] });
  app.all('/mcp', auth, (req, res) => void node(req, res, req.body));
  console.log('[server] bearer-token auth ENABLED');
} else {
  console.warn(
    '[server] WARNING: GATEWAY_TOKEN not set — running WITHOUT auth.\n' +
      '  Only safe behind a firewall / network ACL. Set GATEWAY_TOKEN or use a reverse proxy.',
  );
  app.all('/mcp', (req, res) => void node(req, res, req.body));
}

// health check (handy for load balancers / uptime monitoring)
app.get('/health', (_req, res) => res.json({ ok: true, service: 'dept-web-search' }));

app.listen(PORT, HOST, () => {
  const engine = process.env.SEARCH_ENGINE ?? 'bing';
  const searx = process.env.SEARXNG_URL ? ' (+searxng fallback)' : '';
  console.log(
    `[server] MCP gateway on http://${HOST}:${PORT}/mcp  (engine=${engine}${searx})`,
  );
  console.log(`[server] profile=${process.env.BROWSER_PROFILE_DIR ?? './.profile'}`);
});
