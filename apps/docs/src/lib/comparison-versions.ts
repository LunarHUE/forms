import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { IMPLEMENTATIONS } from "../components/comparisons/implementations";

/*
 * The versions a comparison page was measured with, for the footer in
 * components/page/ComparisonVersions.astro. They come from the files that
 * `bun run comparisons:build` writes, so they always match the sizes shown.
 */

export interface MeasuredVersion {
  readonly name: string;
  readonly version: string;
}

/** What the files have in common. Anything may be missing from an older build. */
interface Entry {
  readonly id: string;
  readonly name?: string;
  readonly version?: string;
}
interface Metrics {
  readonly libraries?: readonly Entry[];
  readonly versions?: Readonly<Record<string, string | undefined>>;
}

/** Other packages in the business app's builds that can change its sizes. */
const TOOLS = { react: "React", valibot: "Valibot", vite: "Vite" };

const label = ({ id, name }: Entry): string =>
  name ?? (Object.hasOwn(IMPLEMENTATIONS, id) ? IMPLEMENTATIONS[id as keyof typeof IMPLEMENTATIONS].label : id);

/**
 * Each package once, for a page such as `login` or `business-app`. Versions
 * without a package, such as native HTML, are left out. Empty until the
 * comparison is built.
 */
export function comparisonVersions(
  comparison: string,
  // Astro runs from apps/docs. import.meta.url points into dist during a build.
  built = resolve(process.cwd(), "public/comparisons"),
): readonly MeasuredVersion[] {
  const read = <T>(file: string): T | undefined => {
    const path = resolve(built, comparison, file);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  };
  const metrics = read<Metrics>("metrics.json");
  const entries: Entry[] = [
    ...(read<Entry[]>("sizes.json") ?? []),
    ...(read<Entry[]>("server-sizes.json") ?? []),
    ...(metrics?.libraries ?? []),
    ...Object.entries(TOOLS).map(([id, name]) => ({ id, name, version: metrics?.versions?.[id] })),
  ];
  const found = new Map<string, MeasuredVersion>();
  for (const entry of entries) {
    const name = label(entry);
    if (entry.version) found.set(`${name} ${entry.version}`, { name, version: entry.version });
  }
  return [...found.values()];
}
