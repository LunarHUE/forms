import { cn } from "cn";
import { useId, type ReactNode } from "react";

import { ComparisonTabs } from "@/components/ui/comparison-controls";

import { setEncoding, useEncoding } from "./encoding";
import type { ChartMetrics, Encoding } from "./metrics";
import "@/components/charts/palette.css";

const ENCODINGS: readonly { readonly value: Encoding; readonly label: string }[] = [
  { value: "gzip", label: "Gzip" },
  { value: "brotli", label: "Brotli" },
  { value: "minified", label: "Minified" },
];

const SERIES: Readonly<Record<string, { color: string; shape: string }>> = {
  lunarhue: { color: "var(--library-lunarhue)", shape: "rounded-full" },
  tanstack: { color: "var(--library-tanstack)", shape: "rounded-[1px]" },
  rhf: { color: "var(--library-rhf)", shape: "rotate-45 rounded-[1px]" },
};
const OTHER = { color: "var(--muted-foreground)", shape: "rounded-full" };

export const seriesColor = (id: string): string => (SERIES[id] ?? OTHER).color;

/** The library's marker, in its colour and shape. */
export function Marker({ id, className }: { id: string; className?: string }) {
  const { color, shape } = SERIES[id] ?? OTHER;
  return (
    <span
      aria-hidden
      className={cn("chart-mark inline-block size-2 shrink-0", shape, className)}
      style={{ backgroundColor: color }}
    />
  );
}

/** The libraries as legend items, in the order of the columns. */
export const legendItems = ({ libraries }: ChartMetrics) =>
  libraries.map(({ id, name }) => ({ id, label: name, color: seriesColor(id) }));

function EncodingTabs() {
  return <ComparisonTabs label="Compression" options={ENCODINGS} value={useEncoding()} onChange={setEncoding} />;
}

interface ChartFrameProps {
  title: string;
  /** Adds the compression tabs, which every size chart on the page shares. */
  sizes?: boolean;
  note: ReactNode;
  /** The same numbers unrounded, behind a disclosure. */
  table: ReactNode;
  children: ReactNode;
}

export function ChartFrame({ title, sizes = false, note, table, children }: ChartFrameProps) {
  const titleId = useId();
  return (
    <figure
      data-pagefind-ignore
      aria-labelledby={titleId}
      className="not-prose @container my-6 overflow-hidden rounded-lg border bg-background text-foreground"
    >
      <figcaption className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 border-b bg-muted px-4">
        <span id={titleId} className="py-2 text-sm font-medium">
          {title}
        </span>
        {sizes && <EncodingTabs />}
      </figcaption>
      <div className="p-4" {...(sizes && { role: "tabpanel", "aria-label": title })}>
        {children}
      </div>
      <p className="px-4 pb-4 text-[13px] leading-5 text-pretty text-muted-foreground">{note}</p>
      <details className="border-t">
        <summary className="cursor-pointer px-4 py-2.5 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
          Exact values
        </summary>
        {table}
      </details>
    </figure>
  );
}

/** What a chart shows until the comparison is built. */
export function NotMeasured({ title }: { title: string }) {
  const titleId = useId();
  return (
    <figure
      data-pagefind-ignore
      aria-labelledby={titleId}
      className="not-prose my-6 overflow-hidden rounded-lg border text-foreground"
    >
      <figcaption id={titleId} className="border-b bg-muted px-4 py-2.5 text-sm font-medium">
        {title}
      </figcaption>
      <div className="px-4 py-10 text-center text-sm leading-6 text-muted-foreground">
        <p className="text-foreground">This chart has no measurements yet.</p>
        <p>
          Run <code className="font-mono text-[13px] text-foreground">bun run comparisons:build</code> from the
          repository root.
        </p>
      </div>
    </figure>
  );
}

interface ValueTableProps {
  label: string;
  /** The first column's heading, then one per value. */
  columns: readonly string[];
  rows: readonly { readonly label: string; readonly values: readonly string[] }[];
}

export function ValueTable({ label, columns, rows }: ValueTableProps) {
  return (
    // Focusable, so the keyboard can scroll it sideways on a phone.
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="overflow-x-auto border-t outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <table aria-label={label} className="w-full text-[13px] whitespace-nowrap">
        <thead>
          <tr className="border-b text-muted-foreground">
            {columns.map((column, index) => (
              <th
                key={column}
                scope="col"
                className={cn("px-3 py-2 font-medium first:pl-4 last:pr-4", index === 0 ? "text-left" : "text-right")}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-b last:border-b-0">
              <th scope="row" className="py-2 pr-3 pl-4 text-left font-normal">
                {row.label}
              </th>
              {row.values.map((value, index) => (
                <td key={columns[index + 1]} className="px-3 py-2 text-right font-mono text-xs tabular-nums last:pr-4">
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
