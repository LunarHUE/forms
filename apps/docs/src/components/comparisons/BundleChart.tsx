import { cn } from "cn";
import { useId, useState, type ReactNode } from "react";

import { GroupedColumns, scaleNote } from "@/components/charts/GroupedColumns";
import { Legend } from "@/components/charts/Legend";
import { columnScale } from "@/components/charts/scale";
import { bytes, type Encoding, type Size } from "@/components/daybook/metrics";
import { ComparisonTabs } from "@/components/ui/comparison-controls";

/** A library keeps its colour in every chart. */
const LIBRARIES = {
  lunarhue: { label: "LunarHUE Forms", color: "var(--library-lunarhue)" },
  tanstack: { label: "TanStack Form", color: "var(--library-tanstack)" },
  rhf: { label: "React Hook Form", color: "var(--library-rhf)" },
  formisch: { label: "Formisch", color: "var(--library-formisch)" },
  native: { label: "Native HTML + JS", color: "var(--library-none)" },
  readers: { label: "LunarHUE native readers", color: "var(--library-lunarhue)" },
  plain: { label: "Plain URLSearchParams", color: "var(--library-none)" },
} as const;
type LibraryId = keyof typeof LIBRARIES;

const ENCODINGS: readonly { readonly value: Encoding; readonly label: string }[] = [
  { value: "gzip", label: "Gzip" },
  { value: "brotli", label: "Brotli" },
  { value: "minified", label: "Minified" },
];

export interface BundleChartProps {
  title: string;
  /** The chart's clusters, like `App` and `Total`. */
  columns: readonly string[];
  /** One entry per library, with a size in bytes for each column. Unmeasured rows have no sizes. */
  rows: readonly { id: LibraryId; sizes: readonly Readonly<Size>[] | undefined }[];
  note: (encoding: Encoding) => ReactNode;
}

/**
 * Bundle sizes as grouped columns on one scale: a cluster for each build, with
 * the libraries in the legend's order in every cluster.
 */
export function BundleChart({ title, columns, rows, note }: BundleChartProps) {
  const titleId = useId();
  const [encoding, setEncoding] = useState<Encoding>("gzip");
  const measured = rows.some(({ sizes }) => sizes);
  const encodingLabel = ENCODINGS.find(({ value }) => value === encoding)?.label;

  return (
    <figure
      data-slot="bundle-chart"
      data-pagefind-ignore
      aria-labelledby={titleId}
      className="not-prose @container my-6 overflow-hidden rounded-lg border bg-background text-foreground"
    >
      <figcaption className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 border-b bg-muted px-4">
        <span id={titleId} className="py-2 text-sm font-medium">
          {title}
        </span>
        {measured && (
          <ComparisonTabs label="Compression" options={ENCODINGS} value={encoding} onChange={setEncoding} />
        )}
      </figcaption>
      {measured ? (
        <div role="tabpanel" aria-label={encodingLabel}>
          <div className="px-4 pt-4">
            <Legend
              items={rows.map(({ id, sizes }) => ({ id, ...LIBRARIES[id], detail: sizes ? undefined : "Not measured" }))}
            />
          </div>
          <Plot columns={columns} rows={rows} encoding={encoding} />
          <div className="px-4 pb-4 text-[13px] leading-5 text-pretty text-muted-foreground">
            {note(encoding)}
          </div>
          <details className="border-t">
            <summary className="cursor-pointer px-4 py-2.5 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
              Exact values
            </summary>
            <ExactTable title={title} columns={columns} rows={rows} encoding={encoding} />
          </details>
        </div>
      ) : (
        <div className="px-4 py-10 text-center text-sm leading-6 text-muted-foreground">
          <p className="text-foreground">The sizes aren't measured.</p>
          <p>
            Run <code className="font-mono text-[13px] text-foreground">bun run comparisons:build</code> from the
            repository root.
          </p>
        </div>
      )}
    </figure>
  );
}

/** Under 1 kB a third decimal keeps the exact byte. */
const inKilobytes = (value: number) => (value / 1000).toFixed(value > 0 && value < 1000 ? 3 : 2);

type PlotProps = Pick<BundleChartProps, "columns" | "rows"> & { encoding: Encoding };

function Plot({ columns, rows, encoding }: PlotProps) {
  const scale = columnScale(rows.flatMap((row) => row.sizes?.map((size) => size[encoding]) ?? []));
  return (
    <div data-slot="bundle-plot" data-scale={scale.kind} className="px-4 py-5">
      <p className="text-xs text-muted-foreground">
        Size in kB, {encoding}.{scaleNote(scale)}
      </p>
      <GroupedColumns
        scale={scale}
        size={columns.length === 1 ? "wide" : "normal"}
        groups={columns.map((label, index) => ({
          id: String(index),
          label,
          columns: rows.map(({ id, sizes }) => {
            const value = sizes?.[index]?.[encoding];
            return {
              id,
              name: LIBRARIES[id].label,
              color: LIBRARIES[id].color,
              value,
              text: value === undefined ? "n/a" : inKilobytes(value),
              spoken: value === undefined ? "Not measured" : `${inKilobytes(value)} kB`,
              exact: value === undefined ? "Not measured" : bytes(value),
            };
          }),
        }))}
      />
    </div>
  );
}

type ExactTableProps = Omit<BundleChartProps, "note"> & { encoding: Encoding };

function ExactTable({ title, columns, rows, encoding }: ExactTableProps) {
  const heading = "px-1.5 py-2 text-right font-medium first:pl-4 first:text-left last:pr-4 @lg:px-3 @lg:first:pl-4 @lg:last:pr-4";
  return (
    // Focusable, so the keyboard can scroll it sideways on a phone.
    <div
      role="region"
      aria-label={`${title}, exact values`}
      tabIndex={0}
      className="overflow-x-auto border-t outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <table aria-label={title} className="w-full text-[13px]">
        <thead>
          <tr className="border-b whitespace-nowrap text-muted-foreground">
            {["Implementation", ...columns].map((column) => (
              <th key={column} scope="col" className={heading}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ id, sizes }) => (
            <tr key={id} className="border-b last:border-b-0">
              <th scope="row" className="py-2 pr-1.5 pl-4 text-left font-normal @lg:pr-3">
                {LIBRARIES[id].label}
              </th>
              {columns.map((column, index) => {
                const size = sizes?.[index];
                return (
                  <td
                    key={column}
                    className={cn(
                      "px-1.5 py-2 text-right last:pr-4 @lg:px-3 @lg:last:pr-4",
                      size ? "font-mono text-[11px] whitespace-nowrap tabular-nums @lg:text-xs" : "text-muted-foreground",
                    )}
                  >
                    {size ? bytes(size[encoding]) : "Not measured"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
