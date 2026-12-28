/** Reads the comparisons from disk while the docs build. Not for the browser. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Scenario } from "../../../../../comparisons/scenarios";
import type { BrowserSize, ImplementationId, ServerSize } from "./implementations";

// Astro runs from apps/docs. import.meta.url points into dist during a build.
const sources = resolve(process.cwd(), "../../comparisons");
const built = resolve(process.cwd(), "public/comparisons");

/** Whether `bun run comparisons:build` has written this preview. */
export const hasPreview = (scenario: Scenario, id: ImplementationId): boolean =>
  existsSync(resolve(built, scenario, id, "index.html"));

/** Empty until the comparisons are built. */
function readSizes<T>(scenario: Scenario, file: string): readonly T[] {
  const path = resolve(built, scenario, file);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
}
export const browserSizes = (scenario: Scenario) => readSizes<BrowserSize>(scenario, "sizes.json");
export const serverSizes = (scenario: Scenario) => readSizes<ServerSize>(scenario, "server-sizes.json");

/** Every source a viewer can show, like `react/rhf/App.tsx`. */
export const sourceFiles = (scenario: Scenario): string[] =>
  readdirSync(resolve(sources, scenario), { recursive: true, encoding: "utf8" }).filter((file) =>
    /^(react|native|get|shared)\/.*\.(tsx?|js)$/.test(file),
  );
export const readSource = (scenario: string, file: string): string =>
  readFileSync(resolve(sources, scenario, file), "utf8");
