import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FIXTURE } from "../components/daybook/fixture";
import { DAYBOOK_CHARTS, daybookMarkdown, daybookTakeaway, readDaybookMetrics } from "./daybook";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "daybook-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("readDaybookMetrics", () => {
  it("gives undefined until the business app is built", () => {
    expect(readDaybookMetrics(join(folder, "metrics.json"))).toBeUndefined();
  });

  it("reads the file and drops what no chart uses", () => {
    const path = join(folder, "metrics.json");
    writeFileSync(path, JSON.stringify({ ...FIXTURE, schemaVersion: 1, versions: { react: "19" } }));
    expect(readDaybookMetrics(path)).toEqual(FIXTURE);
  });
});

describe("daybookMarkdown", () => {
  it.each([
    ["growth", "| App shell | 50,000 B | 50,000 B | 50,000 B |"],
    ["steps", "| Invoice to quote | +2,000 B | \u22122,000 B | 0 B |"],
    ["first-visit", "| LunarHUE Forms | 52,000 B | 66,000 B | 105,000 B |"],
  ])("%s has its numbers in a table", (chart, row) => {
    const lines = daybookMarkdown(chart, FIXTURE).split("\n");
    expect(lines).toContain(row);
    const cells = lines.filter((line) => line.startsWith("|")).map((line) => line.split("|").length);
    expect(new Set(cells).size).toBe(1);
  });

  it.each([
    ["growth", "Every JavaScript file in the build counts once, whether or not a visit loads it."],
    ["steps", "A step is negative when the larger app builds to less JavaScript."],
    ["first-visit", "All three count JavaScript from the build with every page."],
  ])("%s says what it counts and how", (chart, scope) => {
    const markdown = daybookMarkdown(chart, FIXTURE);
    expect(markdown).toContain(scope);
    expect(markdown).toContain("CSS isn't counted. Gzip level 6, each file compressed on its own.");
  });

  it("rejects a chart that doesn't exist", () => {
    expect(() => daybookMarkdown("speed", FIXTURE)).toThrow('There is no Daybook chart called "speed"');
  });
});

it("daybookTakeaway works out its numbers from the measurements", () => {
  expect(daybookTakeaway(FIXTURE)).toBe(
    "After gzip, adding quotes to an app that already had invoices changed its JavaScript by \u22122.00 kB to +2.00 kB across the three versions. " +
      "That is -1.9% to 1.9% of the finished app, whose size runs from 105.00 kB with LunarHUE Forms to 110.00 kB with React Hook Form. " +
      "Opening login first downloads 66.00 kB. The startup shell is 52.00 kB of that.",
  );
});

const article = readFileSync(new URL("../content/docs/comparisons/business-app.mdx", import.meta.url), "utf8");
const implementations = new URL("../../../../comparisons/business-app/implementations/", import.meta.url);

describe("the article", () => {
  // Ignores indentation, since the excerpts start in the middle of a file.
  const flat = (code: string) => code.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
  const excerpts = Array.from(article.matchAll(/^```tsx? title="([^"]+)"\n([\s\S]*?)^```$/gm), ([, file, code]) => ({ file, code }));

  it("has excerpts", () => expect(excerpts.length).toBeGreaterThan(0));
  it.each(excerpts)("quotes $file as it is", ({ file, code }) => {
    expect(flat(readFileSync(new URL(file, implementations), "utf8"))).toContain(flat(code));
  });

  it("links to implementation files that exist", () => {
    const links = Array.from(article.matchAll(/business-app\/implementations\/([^)\s]+)\)/g), ([, file]) => file);
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((file) => !existsSync(new URL(file, implementations)))).toEqual([]);
  });

  it("shows every chart once", () => {
    const charts = Array.from(article.matchAll(/^<DaybookChart chart="([\w-]+)" \/>$/gm), ([, name]) => name);
    expect(charts.toSorted()).toEqual(Object.keys(DAYBOOK_CHARTS).toSorted());
  });
});
