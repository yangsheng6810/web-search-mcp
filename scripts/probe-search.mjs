// End-to-end probe of the browser search path (bypasses MCP, drives the
// shared Chrome directly via connectOverCDP). Validates CDP attach + the
// Bing result extractor on the configured BING_BASE_URL.
//
//   node --env-file=.env scripts/probe-search.mjs "your query"
import { webSearch, readWebpage } from '../dist/tools.js';

const query = process.argv[2] ?? 'github modelcontextprotocol';
console.log(`[probe] query: ${query}`);

const hits = await webSearch(query);
console.log(`[probe] ${hits.length} hit(s)`);
console.log(JSON.stringify(hits.slice(0, 5), null, 2));

if (hits[0]) {
  console.log('\n[probe] --- read first result ---');
  const page = await readWebpage(hits[0].url);
  console.log('title:', page.title);
  console.log('url  :', page.url);
  console.log('text :', page.text.slice(0, 600));
}

process.exit(0);
