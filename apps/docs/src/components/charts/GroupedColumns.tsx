import { cn } from "cn";
import { useId } from "react";

import type { Scale } from "./scale";
import "./palette.css";

export interface Column {
  /** The library's id. */
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** Undefined when nobody measured it. It then gets no column. */
  readonly value: number | undefined;
  /** The value above the column, in the axis's unit. */
  readonly text: string;
  /** The value with its unit, for screen readers. */
  readonly spoken: string;
  /** The exact value, on hover. */
  readonly exact: string;
}

export interface ColumnGroup {
  readonly id: string;
  readonly label: string;
  readonly columns: readonly Column[];
}

const axisNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
/** Bytes as a number of kB, for an axis whose caption names the unit. */
export const axisLabel = (value: number): string => axisNumber.format(value / 1000);

/** What a reader needs to know about a scale that doesn't start at 0. Empty for one that does. */
export const scaleNote = ({ kind, baseline }: Scale): string =>
  kind === "log" ? ` Logarithmic scale from ${axisLabel(baseline)} kB. Compare the values, not the heights.` : "";

interface GroupedColumnsProps {
  groups: readonly ColumnGroup[];
  /** Shared by every group. Pass the same one to charts that are read together. */
  scale: Scale;
  /** `wide` spreads one group over a whole chart. */
  size?: "normal" | "wide" | "small";
}

/**
 * Groups of columns on one axis. Values are above their columns, or below
 * negative ones. The groups are lists of text, so a screen reader gets every
 * value without the columns.
 */
export function GroupedColumns({ groups, scale, size = "normal" }: GroupedColumnsProps) {
  const id = useId();
  const { ticks, baseline, position } = scale;
  const percent = (value: number) => `${value * 100}%`;
  const small = size === "small";
  const height = small ? "h-36" : "h-60";
  // On a phone, values over many thin columns have to run upwards.
  const crowded = groups.reduce((count, { columns }) => count + columns.length, 0) > 6;
  const negative = (ticks[0] ?? 0) < baseline;

  return (
    <div className={cn("relative", small ? "pl-6" : "pl-8")}>
      {/* The space above the axis holds the tallest column's value. */}
      <div aria-hidden className={cn("absolute inset-x-0", height, crowded ? "top-10 @[44rem]:top-6" : "top-6")}>
        {ticks.map((tick) => (
          <div
            key={tick}
            data-slot="bundle-gridline"
            className={cn("absolute right-0 border-t", small ? "left-6" : "left-8", tick === baseline && "border-muted-foreground/60")}
            // Each line sits under its value, so the baseline doesn't cover a very short column.
            style={{ bottom: `calc(${percent(position(tick))} - 1px)` }}
          >
            <span
              className={cn(
                "absolute -top-2 right-full text-[11px] leading-4 text-muted-foreground tabular-nums",
                small ? "pr-1.5" : "pr-2",
              )}
            >
              {axisLabel(tick)}
            </span>
          </div>
        ))}
      </div>
      <div className={cn("relative flex", crowded ? "pt-10 @[44rem]:pt-6" : "pt-6")}>
        {groups.map((group) => (
          <div
            key={group.id}
            data-slot="bundle-section"
            role="group"
            aria-labelledby={`${id}-${group.id}`}
            className={cn("min-w-0 flex-1", small ? "px-0.5" : "px-[5px]")}
          >
            <ul className={cn("flex list-none justify-center", height)}>
              {group.columns.map(({ id: library, name, color, value, text, spoken, exact }) => {
                const from = position(baseline);
                const to = value === undefined ? from : position(value);
                const down = to < from;
                return (
                  <li
                    key={library}
                    data-slot="bundle-bar"
                    data-library={library}
                    title={`${name}, ${group.label}: ${exact}`}
                    className={cn("relative min-w-0 flex-1", size === "wide" ? "max-w-72" : "max-w-11")}
                  >
                    <span className="sr-only">
                      {name}: {spoken}
                    </span>
                    {value !== undefined && (
                      <span
                        aria-hidden
                        data-slot="bundle-fill"
                        className={cn(
                          "chart-mark absolute left-1/2 -translate-x-1/2",
                          down ? "rounded-b-[3px]" : "rounded-t-[3px]",
                          size === "wide" ? "w-1/3" : "w-[calc(100%-2px)] @[44rem]:w-[calc(100%-4px)]",
                        )}
                        style={{
                          bottom: percent(Math.min(from, to)),
                          height: percent(Math.abs(to - from)),
                          backgroundColor: color,
                        }}
                      />
                    )}
                    {/* The background keeps gridlines out of the digits. */}
                    <span
                      aria-hidden
                      data-slot="bundle-value"
                      className={cn(
                        "absolute left-1/2 -translate-x-1/2 bg-background text-[11px] leading-[14px] whitespace-nowrap tabular-nums",
                        value === undefined ? "text-muted-foreground" : "font-medium",
                        crowded &&
                          "rotate-180 [writing-mode:vertical-rl] @[44rem]:rotate-0 @[44rem]:[writing-mode:horizontal-tb]",
                      )}
                      style={down ? { top: `calc(${percent(1 - to)} + 4px)` } : { bottom: `calc(${percent(to)} + 4px)` }}
                    >
                      {text}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p
              id={`${id}-${group.id}`}
              className={cn(
                "text-center text-[13px] leading-5 font-medium",
                // A negative column can reach the bottom, with its value under it.
                !negative ? "pt-2.5" : crowded ? "pt-12 @[44rem]:pt-6" : "pt-6",
              )}
            >
              {group.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
