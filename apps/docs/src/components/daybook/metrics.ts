import type { LibraryMetrics, Metrics } from "../../../../../comparisons/business-app/scripts/metrics";

/*
 * What the Daybook charts read from metrics.json, and the numbers they work
 * out from it. The types come from the script that writes the file.
 */

type PageId = Metrics["pageOrder"][number];
type Build = LibraryMetrics["builds"][number];

export type Size = Pick<Build["total"], "minified" | "gzip" | "brotli">;
export type Encoding = keyof Size;

export interface ChartLibrary extends Pick<LibraryMetrics, "id" | "name"> {
  /** Index N has N pages. Index 0 is the empty app shell. */
  readonly builds: readonly Readonly<Record<"total" | "startup" | "firstVisit", Size>>[];
}

/** The part of `Metrics` the charts use. A whole `Metrics` fits too. */
export interface ChartMetrics {
  readonly pageOrder: readonly PageId[];
  readonly compression: Readonly<Record<keyof Metrics["compression"], number>>;
  readonly libraries: readonly ChartLibrary[];
}

export interface ChartProps {
  /** Leave out until metrics.json exists. The chart then says how to build it. */
  metrics?: ChartMetrics | undefined;
  /** The heading above the chart. */
  title?: string;
}

const size = ({ minified, gzip, brotli }: Size): Size => ({ minified, gzip, brotli });

/**
 * Drops what no chart reads. Astro writes an island's props into the page once
 * per island, and the chunk lists in metrics.json are long.
 */
export function chartMetrics({ pageOrder, compression, libraries }: ChartMetrics): ChartMetrics {
  for (const { id, builds } of libraries) {
    if (builds.length !== pageOrder.length + 1) {
      throw new Error(`${id} has ${builds.length} builds for ${pageOrder.length} pages. Expected one more than the pages.`);
    }
  }
  return {
    pageOrder,
    compression: { gzipLevel: compression.gzipLevel, brotliQuality: compression.brotliQuality },
    libraries: libraries.map(({ id, name, builds }) => ({
      id,
      name,
      builds: builds.map(({ total, startup, firstVisit }) => ({
        total: size(total),
        startup: size(startup),
        firstVisit: size(firstVisit),
      })),
    })),
  };
}

export const PAGE_LABELS: Readonly<Record<PageId, string>> = {
  login: "Login",
  account: "Account",
  "create-customer": "Create customer",
  "edit-customer": "Edit customer",
  product: "Product",
  invoice: "Invoice",
  quote: "Quote",
  company: "Company",
};

/** One name per build, the empty shell first. */
export const stageLabels = ({ pageOrder }: ChartMetrics): string[] => [
  "App shell",
  ...pageOrder.map((page) => PAGE_LABELS[page]),
];

export interface Step {
  /** The page this step adds. */
  readonly page: PageId;
  /** Like "Invoice to quote". */
  readonly label: string;
  /** Change in total JavaScript, in `libraries` order. Negative when the build shrank. */
  readonly changes: readonly number[];
}

export function steps(metrics: ChartMetrics, encoding: Encoding): Step[] {
  const labels = stageLabels(metrics);
  return metrics.pageOrder.map((page, index) => ({
    page,
    label: `${labels[index]} to ${labels[index + 1].toLowerCase()}`,
    changes: metrics.libraries.map(
      ({ builds }) => builds[index + 1].total[encoding] - builds[index].total[encoding],
    ),
  }));
}

/** The build with every page. */
export const fullBuild = ({ builds }: ChartLibrary) => builds[builds.length - 1];

const integer = new Intl.NumberFormat("en-US");
const axis = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

const signOf = (value: number) => (value > 0 ? "+" : value < 0 ? "\u2212" : "");

export const bytes = (value: number): string => `${integer.format(value)} B`;
export const kilobytes = (value: number): string => `${(value / 1000).toFixed(2)} kB`;
export const axisKilobytes = (value: number): string => `${axis.format(value / 1000)} kB`;
export const signedBytes = (value: number): string => signOf(value) + bytes(Math.abs(value));
/** Changes under 1 kB stay in bytes, so a small one never reads as +0.00 kB. */
export const signedSize = (value: number): string =>
  Math.abs(value) < 1000 ? signedBytes(value) : signOf(value) + kilobytes(Math.abs(value));

/** A change in kB without its unit, for a chart whose caption names it. The third decimal keeps a small one exact. */
export const signedNumber = (value: number): string =>
  signOf(value) + (Math.abs(value) / 1000).toFixed(value !== 0 && Math.abs(value) < 1000 ? 3 : 2);

/** What each chart counts, apart from the compression. */
const NOTES = {
  growth: "Every JavaScript file in the build counts once, whether or not a visit loads it.",
  steps:
    "Each step is the total JavaScript of one build minus the build before it. A step is negative when the larger app builds to less JavaScript.",
  "first-visit": "All three count JavaScript from the build with every page.",
} as const;

/** The note under a chart, which its Markdown table gets too. */
export function chartNote(chart: keyof typeof NOTES, { compression }: ChartMetrics, encoding: Encoding): string {
  const compressed = {
    gzip: `Gzip level ${compression.gzipLevel}, each file compressed on its own.`,
    brotli: `Brotli quality ${compression.brotliQuality}, each file compressed on its own.`,
    minified: "Minified, without compression.",
  }[encoding];
  return `${NOTES[chart]} CSS isn't counted. ${compressed}`;
}
