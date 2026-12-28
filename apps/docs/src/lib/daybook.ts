import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  bytes,
  chartMetrics,
  chartNote,
  fullBuild,
  kilobytes,
  signedBytes,
  signedSize,
  stageLabels,
  steps,
  type ChartMetrics,
} from "../components/daybook/metrics";

/*
 * The charts of the business app article. The page draws them with
 * mdx/DaybookChart.astro, and its Markdown copy gets the tables below. Both
 * read the metrics.json that `bun run comparisons:build` writes.
 */

/** Each chart and the heading it has on the page and in Markdown. */
export const DAYBOOK_CHARTS = {
  growth: "Total JavaScript as pages are added",
  steps: "JavaScript each page adds",
  "first-visit": "Opening login first, and the whole app",
} as const;

export type DaybookChart = keyof typeof DAYBOOK_CHARTS;

const isChart = (name: string): name is DaybookChart => Object.hasOwn(DAYBOOK_CHARTS, name);

/** Undefined until the business app is built. Reads the file every time, so a rebuild shows up in dev. */
export function readDaybookMetrics(
  // Astro runs from apps/docs. import.meta.url points into dist during a build.
  path = resolve(process.cwd(), "public/comparisons/business-app/metrics.json"),
): ChartMetrics | undefined {
  return existsSync(path) ? chartMetrics(JSON.parse(readFileSync(path, "utf8"))) : undefined;
}

/** The smallest and largest value of the three versions. */
function range(values: readonly number[], format: (value: number) => string): string {
  const [low, high] = [format(Math.min(...values)), format(Math.max(...values))];
  return low === high ? low : `${low} to ${high}`;
}

/** The article's answer in numbers, for the page and its Markdown. Worked out here so that no rebuild makes it wrong. */
export function daybookTakeaway(metrics = readDaybookMetrics()): string {
  if (!metrics) return "There are no measurements yet. Run `bun run comparisons:build` from the repository root.";
  const quote = steps(metrics, "gzip").find(({ page }) => page === "quote");
  if (!quote) throw new Error("The Daybook builds have no quote page");
  const full = metrics.libraries.map(fullBuild);
  const shares = quote.changes.map((change, index) => (change / full[index].total.gzip) * 100);
  const login = full.map(({ firstVisit }) => firstVisit.gzip);
  const total = full.map((build) => build.total.gzip);
  /** Like "10.00 kB with one library to 12.00 kB with another". */
  const named = (sizes: readonly number[]) => {
    const [low, high] = [Math.min(...sizes), Math.max(...sizes)];
    if (kilobytes(low) === kilobytes(high)) return kilobytes(low);
    return [low, high].map((size) => `${kilobytes(size)} with ${metrics.libraries[sizes.indexOf(size)].name}`).join(" to ");
  };
  return [
    `After gzip, adding quotes to an app that already had invoices changed its JavaScript by ${range(quote.changes, signedSize)} across the three versions.`,
    `That is ${range(shares, (share) => `${share.toFixed(1)}%`)} of the finished app, whose size runs from ${named(total)}.`,
    `Opening login first downloads ${named(login)}. The startup shell is ${range(full.map(({ startup }) => startup.gzip), kilobytes)} of that.`,
  ].join(" ");
}

type Row = readonly [label: string, ...values: string[]];

function table(columns: Row, rows: readonly Row[]): string {
  const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
  return [line(columns), line(columns.map((_, index) => (index === 0 ? "---" : "---:"))), ...rows.map(line)].join("\n");
}

/** The rows of a chart. */
function chartTable(chart: DaybookChart, metrics: ChartMetrics): string {
  const { libraries } = metrics;
  const names = libraries.map(({ name }) => name);

  switch (chart) {
    case "growth":
      return table(
        ["Last page added", ...names],
        stageLabels(metrics).map((label, stage) => [label, ...libraries.map(({ builds }) => bytes(builds[stage].total.gzip))]),
      );
    case "steps":
      return table(
        ["Step", ...names],
        steps(metrics, "gzip").map(({ label, changes }) => [label, ...changes.map(signedBytes)]),
      );
    case "first-visit":
      return table(
        ["Library", "Startup shell", "Login, first visit", "All pages"],
        libraries.map((library) => {
          const { startup, firstVisit, total } = fullBuild(library);
          return [library.name, bytes(startup.gzip), bytes(firstVisit.gzip), bytes(total.gzip)];
        }),
      );
  }
}

/** A chart as a Markdown table, or how to measure it while there is no metrics.json. */
export function daybookMarkdown(name: string, metrics = readDaybookMetrics()): string {
  if (!isChart(name)) throw new Error(`There is no Daybook chart called "${name}"`);
  const heading = `**${DAYBOOK_CHARTS[name]}**`;
  if (!metrics) {
    return `${heading}\n\nThis chart has no measurements yet. Run \`bun run comparisons:build\` from the repository root.`;
  }
  return `${heading}\n\n${chartTable(name, metrics)}\n\n${chartNote(name, metrics, "gzip")}`;
}
