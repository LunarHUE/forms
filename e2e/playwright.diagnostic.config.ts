// TEMPORARY, never merge. Compares lost Firefox clicks with tracing on and off.
// Run by .github/workflows/firefox-click-diagnostic.yml, which sets E2E_BROWSER
// and E2E_FRAMEWORKS so the base config builds and serves only React 19.
import { defineConfig } from "@playwright/test";
import base from "./playwright.config.js";
import type { Options } from "./specs/fixtures.js";

const [react19, ...others] = base.projects ?? [];
if (react19?.name !== "react19" || others.length > 0 || process.env["E2E_BROWSER"] !== "firefox") {
  throw new Error("Run this with E2E_FRAMEWORKS=react19 and E2E_BROWSER=firefox.");
}

const seed = process.env["DIAGNOSTIC_SEED"];
if (seed === undefined || seed === "") throw new Error("Set DIAGNOSTIC_SEED.");

// Worker processes load this file again, so the coin has to give the same order each time.
let state = 0x811c9dc5;
for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 0x01000193) >>> 0;
function coin(): boolean {
  state = (state + 0x6d2b79f5) >>> 0;
  let mixed = Math.imul(state ^ (state >>> 15), state | 1);
  mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
  return ((mixed ^ (mixed >>> 14)) & 1) === 1;
}

// Playwright's trace option belongs to the worker, so it can't change between
// tests in one browser. Instead each block runs one project per arm, in random
// order, and Playwright runs projects in the order listed here. 40 blocks of
// 25 trials (reset-click.spec.ts) give 1000 per arm.
const arms = {
  // As a string, the option takes Playwright's defaults, which turn screenshots and snapshots on.
  on: "retain-on-failure",
  off: "off",
} as const;
const blocks = Array.from({ length: 40 }, () => (coin() ? (["on", "off"] as const) : (["off", "on"] as const)));

export default defineConfig<Options>({
  ...base,
  testDir: "diagnostic",
  // Each trial counts once. A failure is a result, never retried.
  retries: 0,
  // Something other than the rare lost click is wrong by then. The report says the run is incomplete.
  maxFailures: 40,
  globalTimeout: 20 * 60_000,
  reporter: [["./diagnostic/reporter.ts"]],
  metadata: { seed },
  projects: blocks.flatMap((order, block) =>
    order.map((arm) => ({
      ...react19,
      name: `trace-${arm}-${String(block + 1).padStart(2, "0")}`,
      metadata: { arm },
      use: { ...react19.use, trace: arms[arm] },
    })),
  ),
});
