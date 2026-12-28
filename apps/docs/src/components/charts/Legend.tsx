import type { ReactNode } from "react";

import "./palette.css";

export interface LegendItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly color: string;
  /** Small text under the label. */
  readonly detail?: string | undefined;
}

/** Names the colours once, in the order the columns have in every group. */
export function Legend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul
      data-slot="chart-legend"
      aria-label="Implementations"
      className="flex list-none flex-wrap gap-x-6 gap-y-2.5 text-[13px] leading-4"
    >
      {items.map(({ id, label, color, detail }) => (
        <li key={id} className="flex gap-2">
          <span
            aria-hidden
            className="chart-mark mt-[3px] size-2.5 shrink-0 rounded-[2px]"
            style={{ backgroundColor: color }}
          />
          <span>
            <span className="font-medium">{label}</span>
            {detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
