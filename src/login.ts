// One-time interactive login for the shared service account.
//
// Opens a REAL (headed) browser at the persistent profile, so the admin can
// complete SSO/2FA once. Then it exports an OS-agnostic session snapshot
// (cookies + localStorage) to STORAGE_STATE_FILE — the cross-OS-safe way to
// carry that login to a headless Linux server (BROWSER_MODE=storagestate).
//
//   npm run login                                # Windows PC with a display
//   LOGIN_START_URL=https://wiki.internal npm run login
//
// Run this on the Windows PC (or any machine with a display). When done it
// writes BOTH the persistent profile (for `persistent` mode on the same
// machine) AND `auth.json` (copy to a Linux server for `storagestate` mode).

import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { chromium } from 'playwright-core';

const profileDir = process.env.BROWSER_PROFILE_DIR ?? './.profile';
const startUrl = process.env.LOGIN_START_URL ?? 'https://www.bing.com/';
const exportPath = process.env.STORAGE_STATE_FILE ?? './auth.json';

void (async () => {
  const ctx = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  await page.goto(startUrl);

  console.log('\n========================================================');
  console.log('  One-time login — shared service account');
  console.log('  Browser opened at:', startUrl);
  console.log('  1) Sign in with the shared account (SSO / 2FA).');
  console.log('  2) Confirm you are logged in to the search engine / portal.');
  console.log('  3) Come back here and press Enter to export the session.');
  console.log('========================================================\n');

  let exported = false;
  try {
    const rl = readline.createInterface({ input, output });
    await rl.question('Press Enter once logged in (exports snapshot + closes browser)... ');
    rl.close();
    try {
      await ctx.storageState({ path: exportPath });
      exported = true;
      console.log(`[login] session snapshot exported → ${exportPath}`);
      console.log('         (OS-agnostic JSON — copy this to the Linux server,');
      console.log('          set BROWSER_MODE=storagestate there)');
    } catch (e) {
      console.error('[login] storageState export failed:', e instanceof Error ? e.message : e);
    }
  } catch {
    // stdin not a TTY (e.g. under a service manager) — fall back to window-close.
    console.log('  (no TTY — close the browser window to finish)');
    await new Promise<void>((resolve) => {
      ctx.on('close', () => resolve());
    });
  }

  try {
    await ctx.close();
  } catch {
    /* ignore */
  }
  console.log(
    exported
      ? `Done. Profile=${profileDir} (same-machine mode); snapshot=${exportPath} (cross-OS mode).`
      : `Done. Profile persisted to ${profileDir} (same-machine mode only).`,
  );
})();
