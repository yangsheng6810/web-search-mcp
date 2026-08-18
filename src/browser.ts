// Browser manager — supports three deployment modes selected by BROWSER_MODE,
// so the same codebase works whether the browser+gateway run on one machine,
// the login is a cross-OS snapshot, or the browser lives on a Windows PC and
// the gateway attaches to it over CDP.
//
//   BROWSER_MODE=persistent   launch a persistent profile on THIS machine
//                             (login was done here via `npm run login`).
//   BROWSER_MODE=storagestate ephemeral browser + context loaded from
//                             STORAGE_STATE_FILE (a JSON snapshot exported on
//                             another OS — the cross-OS-safe way to carry login).
//   BROWSER_MODE=cdp          attach to an already-running, already-logged-in
//                             browser via CDP_ENDPOINT (e.g. a Chrome on a
//                             Windows PC, reached through an SSH tunnel).
//
// Per request: a fresh tab in the logged-in context (cookie isolation is NOT
// wanted here — we want the shared login). Concurrency is capped so one slow
// page can't starve others.

import 'dotenv/config';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';

const MODE = (process.env.BROWSER_MODE ?? 'persistent').toLowerCase();
const profileDir = process.env.BROWSER_PROFILE_DIR ?? './.profile';
const cdpEndpoint = process.env.CDP_ENDPOINT ?? '';
const storageStateFile = process.env.STORAGE_STATE_FILE ?? './auth.json';
const headless = (process.env.HEADLESS ?? 'true').toLowerCase() !== 'false';
const maxConcurrent = Math.max(1, Number(process.env.MAX_CONCURRENT_PAGES ?? '4'));

let browser: Browser | null = null; // only for storagestate / cdp
let context: BrowserContext | null = null;

// --- tiny async semaphore ---
let active = 0;
const waiters: Array<() => void> = [];

async function acquire(): Promise<void> {
  if (active < maxConcurrent) {
    active++;
    return;
  }
  await new Promise<void>((resolve) =>
    waiters.push(() => {
      active++;
      resolve();
    }),
  );
}

function release(): void {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
}

async function ensureContext(): Promise<BrowserContext> {
  if (context) return context;

  if (MODE === 'cdp') {
    if (!cdpEndpoint) {
      throw new Error('BROWSER_MODE=cdp requires CDP_ENDPOINT (e.g. http://127.0.0.1:9222)');
    }
    browser = await chromium.connectOverCDP(cdpEndpoint);
    // Reuse the running browser's DEFAULT (logged-in) context. Do NOT call
    // browser.close() on shutdown — that would kill the user's Chrome.
    context = browser.contexts()[0] ?? (await browser.newContext());
    return context;
  }

  if (MODE === 'storagestate') {
    browser = await chromium.launch({
      headless,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    context = await browser.newContext({ storageState: storageStateFile });
    return context;
  }

  // persistent (default)
  context = await chromium.launchPersistentContext(profileDir, {
    headless,
    args: [
      '--no-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-dev-shm-usage',
    ],
  });
  context.on('close', () => {
    context = null;
  });
  return context;
}

/** Run a callback in a fresh, isolated tab; always closes the tab. */
export async function withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
  const ctx = await ensureContext();
  await acquire();
  const page = await ctx.newPage();
  try {
    return await fn(page);
  } finally {
    try {
      await page.close();
    } catch {
      /* ignore */
    }
    release();
  }
}

export async function closeBrowser(): Promise<void> {
  if (MODE === 'cdp') {
    // Attached browser: never kill the user's Chrome — just drop our handle.
    browser = null;
    context = null;
    return;
  }
  try {
    if (context) await context.close();
  } catch {
    /* ignore */
  }
  try {
    if (browser) await browser.close();
  } catch {
    /* ignore */
  }
  context = null;
  browser = null;
}
