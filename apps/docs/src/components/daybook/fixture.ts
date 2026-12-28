import type { ChartMetrics, Size } from "./metrics";

/*
 * Made-up round numbers for the tests in this folder. They measure nothing, so
 * never import this file from a page or a component.
 */

const size = (minified: number): Size => ({ minified, gzip: minified / 2, brotli: minified / 4 });

/** Minified totals per stage. The second library shrinks when quote is added. */
const TOTALS = {
  lunarhue: [100_000, 140_000, 150_000, 160_000, 170_000, 180_000, 200_000, 204_000, 210_000],
  tanstack: [100_000, 160_000, 166_000, 176_000, 180_000, 188_000, 212_000, 208_000, 216_000],
  rhf: [100_000, 130_000, 144_000, 156_000, 168_000, 176_000, 206_000, 206_000, 220_000],
};

const pageOrder: ChartMetrics["pageOrder"] = [
  "login",
  "account",
  "create-customer",
  "edit-customer",
  "product",
  "invoice",
  "quote",
  "company",
];

const library = (id: keyof typeof TOTALS, name: string) => ({
  id,
  name,
  builds: TOTALS[id].map((total, stage) => ({
    total: size(total),
    startup: size(104_000),
    firstVisit: size(stage === 0 ? 104_000 : 132_000),
  })),
});

export const FIXTURE: ChartMetrics = {
  pageOrder,
  compression: { gzipLevel: 6, brotliQuality: 11 },
  libraries: [
    library("lunarhue", "LunarHUE Forms"),
    library("tanstack", "TanStack Form"),
    library("rhf", "React Hook Form"),
  ],
};
