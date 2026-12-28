import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SCREENS, screenFromHash } from "./screens";
import { indexSources, screenFiles } from "./sources";

const app = new URL("../../../../../comparisons/business-app/", import.meta.url);
const implementations = fileURLToPath(new URL("implementations", app));
const index = indexSources(implementations);

describe("indexSources", () => {
  it("starts every screen at its own file, without repeats", () => {
    for (const screens of Object.values(index)) {
      for (const { id } of SCREENS) {
        expect(screens[id][0]).toBe(`${id}.tsx`);
        expect(new Set(screens[id]).size).toBe(screens[id].length);
      }
    }
  });

  // Catches an import the index can't read, and a module nothing uses any more.
  it("reaches every file in each library's folder", () => {
    for (const [library, screens] of Object.entries(index)) {
      const reached = [...new Set(Object.values(screens).flat())];
      expect(reached.sort(), library).toEqual(readdirSync(join(implementations, library)).sort());
    }
  });

  it("follows imports between modules, and only those", () => {
    const folder = mkdtempSync(join(tmpdir(), "daybook-"));
    writeFileSync(
      join(folder, "login.tsx"),
      'import { v } from "valibot";\nimport { Load } from "../../app/components/Load";\nimport {\n  a,\n} from "./a";\nimport "./b";',
    );
    writeFileSync(join(folder, "a.tsx"), 'export { c } from "./c";\nimport { b } from "./b";');
    writeFileSync(join(folder, "b.ts"), 'import { a } from "./a";');
    writeFileSync(join(folder, "c.ts"), "");
    writeFileSync(join(folder, "unused.ts"), "");
    expect(screenFiles(folder, "login")).toEqual(["login.tsx", "a.tsx", "b.ts", "c.ts"]);
    rmSync(folder, { recursive: true });
  });
});

describe("SCREENS", () => {
  it("matches the app's pages", () => {
    const navigation = readFileSync(new URL("app/navigation.tsx", app), "utf8");
    const pages = [...navigation.matchAll(/\{ id: "([^"]+)".*?title: "([^"]+)"/g)].map(([, id, title]) => ({ id, title }));
    expect(SCREENS).toEqual(pages);
  });

  it("reads the screen from the app's hash", () => {
    expect(screenFromHash("#/edit-customer/cus_2")).toBe("edit-customer");
    expect(screenFromHash("#/")).toBeUndefined();
    expect(screenFromHash("")).toBeUndefined();
  });
});
