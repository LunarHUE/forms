import { describe, expect, it } from "vitest";

import { PAGE_IDS } from "./config.ts";
import { createProject, rhf, tanstack } from "./fixture.ts";
import { measureLibraries } from "./metrics.ts";

describe("measureLibraries", () => {
  it("builds the shell and every prefix, and writes runnable full builds", async () => {
    const project = createProject();
    const libraries = [rhf, tanstack].map((item) => ({ ...item, version: "1.0.0" }));
    const { metrics, files } = await measureLibraries(project, libraries, { react: "19" });

    expect(files.get("metrics.json")).toBe(JSON.stringify(metrics, null, 2) + "\n");
    expect(metrics.libraries.map((item) => item.id)).toEqual(["rhf", "tanstack"]);
    for (const { id, builds, full } of metrics.libraries) {
      expect(builds.map((build) => build.pages)).toEqual(
        Array.from({ length: PAGE_IDS.length + 1 }, (_, count) => PAGE_IDS.slice(0, count)),
      );
      expect(builds[0]).toEqual(metrics.libraries[0]?.builds[0]);
      expect(builds[0]?.firstVisit).toEqual(builds[0]?.total);
      expect(builds[1]?.total.minified).toBeGreaterThan(builds[0]?.total.minified ?? Infinity);
      expect(builds.at(-1)?.firstVisit.minified).toBeLessThan(builds.at(-1)?.total.minified ?? 0);
      expect(full.pages.map((page) => page.id)).toEqual([...PAGE_IDS]);

      const scripts = [...files].filter(([name]) => name.startsWith(id + "/") && name.endsWith(".js"));
      expect(scripts).toHaveLength(full.chunks.length);
      const written = scripts.reduce((total, [, code]) => total + Buffer.byteLength(code), 0);
      expect(builds.at(-1)?.total).toMatchObject({ files: scripts.length, minified: written });
      const code = scripts.map(([, content]) => String(content)).join("\n");
      for (const page of PAGE_IDS) expect(code).toContain(`${id}-${page}-marker`);
      expect(code).not.toContain(id === "rhf" ? "tanstack-login-marker" : "rhf-login-marker");

      // Every file the page links to was written.
      const html = String(files.get(id + "/index.html"));
      const links = [...html.matchAll(/(?:href|src)="\.\/([^"]+)"/g)].map((match) => match[1]);
      expect(links.some((link) => link?.endsWith(".css"))).toBe(true);
      for (const link of links) expect(files.has(id + "/" + link)).toBe(true);
    }
  });
});
