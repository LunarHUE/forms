import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

import { LIBRARIES, SCREENS, type LibraryId, type ScreenFiles, type ScreenId, type SourceIndex } from "./screens";

/** One folder per library. Astro runs from apps/docs, and import.meta.url points into dist during a build. */
export const IMPLEMENTATIONS = resolve(process.cwd(), "../../comparisons/business-app/implementations");

/** `from "./x"` and `import("./x")`. Imports of `../../app` are shared by every library, so they are left out. */
const LOCAL_IMPORT = /\b(?:from|import)\s*\(?\s*["'](\.\/[^"']+)["']/g;

function resolveModule(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const found = [base, `${base}.tsx`, `${base}.ts`].find((path) => /\.tsx?$/.test(path) && existsSync(path));
  if (!found) throw new Error(`Can't find ${specifier}, imported by ${from}`);
  return found;
}

/** A screen's file and every module of its own library that it reaches. */
export function screenFiles(folder: string, screen: ScreenId): ScreenFiles {
  const entry = resolve(folder, `${screen}.tsx`);
  const found = new Set([entry]);
  // A Set also visits what is added while it is being iterated.
  for (const path of found) {
    for (const [, specifier] of readFileSync(path, "utf8").matchAll(LOCAL_IMPORT)) {
      if (specifier) found.add(resolveModule(path, specifier));
    }
  }
  found.delete(entry);
  return [`${screen}.tsx`, ...[...found].map((path) => relative(folder, path))];
}

/** Which files each library's screens use. `implementations` is the folder that holds one folder per library. */
export function indexSources(implementations: string): SourceIndex {
  const library = (id: LibraryId) =>
    Object.fromEntries(
      SCREENS.map((screen) => [screen.id, screenFiles(resolve(implementations, id), screen.id)]),
    ) as Record<ScreenId, ScreenFiles>;
  return Object.fromEntries(LIBRARIES.map(({ id }) => [id, library(id)])) as Record<
    LibraryId,
    Record<ScreenId, ScreenFiles>
  >;
}
