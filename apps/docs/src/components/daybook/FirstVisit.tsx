import { GroupedColumns, scaleNote } from "@/components/charts/GroupedColumns";
import { Legend } from "@/components/charts/Legend";
import { columnScale } from "@/components/charts/scale";

import { useEncoding } from "./encoding";
import { bytes, chartNote, fullBuild, kilobytes, type ChartMetrics, type ChartProps } from "./metrics";
import { ChartFrame, legendItems, NotMeasured, seriesColor, ValueTable } from "./parts";

const TITLE = "Opening login first, and the whole app";

/** Three downloads of the finished app. Startup is part of login, and login is part of the whole. */
const PARTS = [
  { key: "startup", label: "Startup shell" },
  { key: "firstVisit", label: "Login, first visit" },
  { key: "total", label: "All pages" },
] as const;

export function FirstVisit({ metrics, title = TITLE }: ChartProps) {
  return metrics ? <Chart metrics={metrics} title={title} /> : <NotMeasured title={title} />;
}

function Chart({ metrics, title }: { metrics: ChartMetrics; title: string }) {
  const encoding = useEncoding();
  const builds = metrics.libraries.map((library) => ({ ...library, full: fullBuild(library) }));
  const scale = columnScale(builds.flatMap(({ full }) => PARTS.map(({ key }) => full[key][encoding])));

  return (
    <ChartFrame
      title={title}
      sizes
      note={chartNote("first-visit", metrics, encoding)}
      table={
        <ValueTable
          label={`${title}, exact values`}
          columns={["Library", ...PARTS.map(({ label }) => label)]}
          rows={builds.map(({ name, full }) => ({
            label: name,
            values: PARTS.map(({ key }) => bytes(full[key][encoding])),
          }))}
        />
      }
    >
      <Legend items={legendItems(metrics)} />
      <p className="mt-5 text-xs text-muted-foreground">
        Size in kB, {encoding}.{scaleNote(scale)}
      </p>
      <GroupedColumns
        scale={scale}
        groups={PARTS.map(({ key, label }) => ({
          id: key,
          label,
          columns: builds.map(({ id, name, full }) => {
            const value = full[key][encoding];
            return {
              id,
              name,
              color: seriesColor(id),
              value,
              text: (value / 1000).toFixed(2),
              spoken: kilobytes(value),
              exact: bytes(value),
            };
          }),
        }))}
      />
    </ChartFrame>
  );
}
