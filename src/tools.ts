// Search + read tools, all driven by the shared logged-in browser session.
// `web_search` tries the configured engine first, then falls back to a
// self-hosted SearXNG (if SEARXNG_URL is set) — useful when the intranet
// machine also has outbound internet for public queries.

import 'dotenv/config';
import type { Page } from 'playwright-core';
import { withPage } from './browser.js';

const ENGINE = (process.env.SEARCH_ENGINE ?? 'bing').toLowerCase();
const SEARCH_URL_TEMPLATE = process.env.SEARCH_URL_TEMPLATE ?? '';
const BING_BASE_URL = (process.env.BING_BASE_URL ?? 'https://www.bing.com').replace(/\/$/, '');
const RESULT_COUNT = Math.max(1, Number(process.env.RESULT_COUNT ?? '10'));
const TIMEOUT = Number(process.env.PAGE_TIMEOUT_MS ?? '20000');
const SEARXNG_URL = process.env.SEARXNG_URL ?? '';

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

function buildUrl(query: string, eng: string): string {
  if (SEARCH_URL_TEMPLATE) {
    return SEARCH_URL_TEMPLATE.replaceAll('{q}', encodeURIComponent(query));
  }
  const q = encodeURIComponent(query);
  switch (eng) {
    case 'google':
      return `https://www.google.com/search?q=${q}&num=${RESULT_COUNT}`;
    case 'duck':
      return `https://duckduckgo.com/html/?q=${q}`;
    case 'bing':
    default:
      return `${BING_BASE_URL}/search?q=${q}&count=${RESULT_COUNT}`;
  }
}

// Retry page.evaluate across late navigations/redirects. cn.bing.com (and many
// engines) redirect after the initial load, which destroys the execution
// context mid-evaluate; a short wait + retry lets the page settle.
async function retryOnNav<T>(thunk: () => Promise<T>, retries = 6): Promise<T> {
  for (let i = 0; i < retries; i++) {
    try {
      return await thunk();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (
        i < retries - 1 &&
        /execution context was destroyed|target closed|cannot find context|navigation/i.test(
          msg,
        )
      ) {
        await new Promise<void>((r) => setTimeout(r, 400));
        continue;
      }
      throw e;
    }
  }
  throw new Error('retryOnNav: exhausted retries');
}

// Tuned extractor for Bing's result DOM (stable enough for a PoC).
async function extractBing(page: Page, count: number): Promise<SearchHit[]> {
  return retryOnNav(() =>
    page.evaluate((c) => {
      const hits: { title: string; url: string; snippet: string }[] = [];
      document.querySelectorAll('#b_results > li.b_algo').forEach((it, i) => {
        if (i >= c) return;
        const a = it.querySelector('h2 a') as HTMLAnchorElement | null;
        if (!a) return;
        const snip = it.querySelector('.b_caption p, p');
        hits.push({
          title: (a.textContent || '').trim(),
          url: a.href,
          snippet: snip ? (snip.textContent || '').trim() : '',
        });
      });
      return hits;
    }, count),
  );
}

// Generic fallback: pull anchor links + nearby text. Works (loosely) for
// Google/DuckDuckGo/internal portals whose DOM differs from Bing.
// For a real internal portal you'll usually want a tuned extractor — drop in
// alongside extractBing and select on engine name.
async function extractGeneric(page: Page, count: number): Promise<SearchHit[]> {
  return retryOnNav(() =>
    page.evaluate((c) => {
      const hits: { title: string; url: string; snippet: string }[] = [];
      const seen = new Set<string>();
      document.querySelectorAll('a').forEach((a: HTMLAnchorElement) => {
        if (hits.length >= c) return;
        const href = a.href;
        if (!href || href.startsWith('javascript:') || href.startsWith('#') || seen.has(href)) return;
        const title = (a.textContent || '').trim();
        if (title.length < 8) return;
        const container = a.closest('li,div,article,tr');
        const snippet =
          container && container.textContent
            ? container.textContent.replace(/\s+/g, ' ').trim().slice(0, 300)
            : '';
        seen.add(href);
        hits.push({ title, url: href, snippet });
      });
      return hits;
    }, count),
  );
}

async function searchWithBrowser(query: string, engine?: string): Promise<SearchHit[]> {
  const eng = (engine ?? ENGINE).toLowerCase();
  const url = buildUrl(query, eng);
  return withPage(async (page) => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    // cn.bing.com and others redirect after the initial load; let the page
    // settle (waitForSelector survives the redirect) before extracting.
    // evalStable also retries mid-evaluate if a late nav slips through.
    try {
      await page.waitForLoadState('domcontentloaded', { timeout: TIMEOUT });
    } catch {
      /* ignore */
    }
    try {
      await page.waitForSelector(eng === 'bing' ? '#b_results' : 'body', { timeout: TIMEOUT });
    } catch {
      /* ignore */
    }
    return eng === 'bing' ? extractBing(page, RESULT_COUNT) : extractGeneric(page, RESULT_COUNT);
  });
}

// SearXNG fallback — server-side aggregation, needs outbound internet.
// Only used when the browser engine returns nothing or throws.
async function searchWithSearxng(query: string): Promise<SearchHit[]> {
  if (!SEARXNG_URL) return [];
  const url = `${SEARXNG_URL.replace(/\/$/, '')}/search?q=${encodeURIComponent(query)}&format=json`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  const j = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };
  return (j.results ?? []).slice(0, RESULT_COUNT).map((r) => ({
    title: r.title ?? '',
    url: r.url ?? '',
    snippet: r.content ?? '',
  }));
}

export async function webSearch(query: string, engine?: string): Promise<SearchHit[]> {
  try {
    const hits = await searchWithBrowser(query, engine);
    if (hits.length > 0) return hits;
  } catch (e) {
    console.error('[search] browser engine failed:', e instanceof Error ? e.message : e);
  }
  if (SEARXNG_URL) {
    try {
      const hits = await searchWithSearxng(query);
      if (hits.length > 0) return hits;
    } catch (e) {
      console.error('[search] searxng fallback failed:', e instanceof Error ? e.message : e);
    }
  }
  return [];
}

export async function readWebpage(
  url: string,
): Promise<{ title: string; text: string; url: string }> {
  return withPage(async (page) => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    const data = await page.evaluate(() => {
      const root =
        (document.querySelector('article, main, [role="main"]') as HTMLElement | null) ||
        document.body;
      const raw = (root?.innerText || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      return { title: document.title || '', text: raw };
    });
    return { title: data.title, text: data.text.slice(0, 20000), url };
  });
}
