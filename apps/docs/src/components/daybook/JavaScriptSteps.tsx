import { GroupedColumns } from "@/components/charts/GroupedColumns";
import { Legend } from "@/components/charts/Legend";
import { signedScale } from "@/components/charts/scale";

import { useEncoding } from "./encoding";
import { chartNote, PAGE_LABELS, signedBytes, signedNumber, signedSize, steps, type ChartMetrics, type ChartProps } from "./metrics";
import { ChartFrame, legendItems, NotMeasured, seriesColor, ValueTable } from "./parts";

const TITLE = "JavaScript each page adds";

/** The difference between each build and the one before it. */
export function JavaScriptSteps({ metrics, title = TITLE }: ChartProps) {
  return metrics ? <Chart metrics={metrics} title={title} /> : <NotMeasured title={title} />;
}

function Chart({ metrics, title }: { metrics: ChartMetrics; title: string }) {
  const encoding = useEncoding();
  const { libraries } = metrics;
  const changes = steps(metrics, encoding);
  const scale = signedScale(changes.flatMap((step) => step.changes));

  return (
    <ChartFrame
      title={title}
      sizes
      note={chartNote("steps", metrics, encoding)}
      table={
        <ValueTable
          label={`${title}, exact values`}
          columns={["Step", ...libraries.map(({ name }) => name)]}
          rows={changes.map((step) => ({ label: step.label, values: step.changes.map(signedBytes) }))}
        />
      }
    >
      <Legend items={legendItems(metrics)} />
      <p className="mt-5 text-xs text-muted-foreground">
        Change in kB, {encoding}, in the order the pages were added. Every section has the same scale.
      </p>
      <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-5 @[44rem]:grid-cols-4 @[44rem]:gap-x-6">
        {changes.map((step) => (
          <GroupedColumns
            key={step.page}
            size="small"
            scale={scale}
            groups={[
              {
                id: step.page,
                label: PAGE_LABELS[step.page],
                columns: libraries.map(({ id, name }, index) => {
                  const value = step.changes[index];
                  return {
                    id,
                    name,
                    color: seriesColor(id),
                    value,
                    text: signedNumber(value),
                    spoken: signedSize(value),
                    exact: signedBytes(value),
                  };
                }),
              },
            ]}
          />
        ))}
      </div>
    </ChartFrame>
  );
}
