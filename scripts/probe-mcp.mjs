// End-to-end MCP client probe: connects to the gateway over Streamable HTTP
// (the exact path real clients use), lists tools, and calls web_search.
//
//   node scripts/probe-mcp.mjs http://127.0.0.1:8787/mcp "your query"
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const url = process.argv[2] ?? 'http://127.0.0.1:8787/mcp';
const query = process.argv[3] ?? 'playwright mcp server github';

const client = new Client({ name: 'probe-mcp', version: '0.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
console.log('[mcp] connected to', url);

const tools = await client.listTools();
console.log('[mcp] tools:', tools.tools.map((t) => t.name).join(', '));

console.log(`[mcp] calling web_search("${query}")...`);
const res = await client.callTool({ name: 'web_search', arguments: { query } });
console.log('[mcp] content blocks:', res.content?.length ?? 0);
for (const block of res.content ?? []) {
  if (block.type === 'text') {
    console.log('---- text block ----');
    console.log(block.text);
  }
}

await client.close();
process.exit(0);
