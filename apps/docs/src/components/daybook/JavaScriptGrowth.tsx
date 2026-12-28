import { useState, type KeyboardEvent, type PointerEvent } from "react";

import { fittedLogScale } from "@/components/charts/scale";

import { useEncoding } from "./encoding";
import { axisKilobytes, bytes, chartNote, kilobytes, stageLabels, type ChartMetrics, type ChartProps } from "./metrics";
import { ChartFrame, Marker, NotMeasured, seriesColor, ValueTable } from "./parts";

const TITLE = "Total JavaScript as pages are added";

/**
 * Every JavaScript file in each build, from the empty shell to the whole app.
 * The row above the lines is both the legend and the values at the selected
 * stage. Pointing at the plot, dragging or the arrow keys move the stage.
 */
export function JavaScriptGrowth({ metrics, title = TITLE }: ChartProps) {
  return metrics ? <Chart metrics={metrics} title={title} /> : <NotMeasured title={title} />;
}

function Chart({ metrics, title }: { metrics: ChartMetrics; title: string }) {
  const encoding = useEncoding();
  const stages = stageLabels(metrics);
  const last = stages.length - 1;
  const [selected, setSelected] = useState(last);

  const series = metrics.libraries.map(({ id, name, builds }) => ({
    id,
    name,
    values: builds.map(({ total }) => total[encoding]),
  }));
  // The three builds stay close, so the axis covers only the sizes they have.
  const { kind, ticks, position } = fittedLogScale(series.flatMap(({ values }) => values));
  // Percentages of the plot. Each stage sits in the middle of its own column.
  const x = (stage: number) => ((stage + 0.5) / stages.length) * 100;
  const y = (value: number) => 100 - position(value) * 100;

  const pointAt = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (width === 0) return;
    const stage = Math.floor(((event.clientX - left) / width) * stages.length);
    setSelected(Math.min(last, Math.max(0, stage)));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = {
      ArrowLeft: selected - 1,
      ArrowDown: selected - 1,
      ArrowRight: selected + 1,
      ArrowUp: selected + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(Math.min(last, Math.max(0, next)));
  };

  const stageName = `Stage ${selected + 1} of ${stages.length}, ${selected === 0 ? "app shell" : `${stages[selected].toLowerCase()} added`}`;

  return (
    <ChartFrame
      title={title}
      sizes
      note={chartNote("growth", metrics, encoding)}
      table={
        <ValueTable
          label={`${title}, exact values`}
          columns={["Stage", ...series.map(({ name }) => name)]}
          rows={stages.map((label, stage) => ({ label, values: series.map(({ values }) => bytes(values[stage])) }))}
        />
      }
    >
      <p className="text-[13px] leading-5 text-muted-foreground">{stageName}</p>
      <dl className="mt-1 grid gap-x-6 gap-y-1 @md:flex @md:flex-wrap">
        {series.map(({ id, name, values }) => (
          <div key={id} className="flex items-center gap-2 text-[13px] leading-5">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <Marker id={id} />
              {name}
            </dt>
            <dd className="ml-auto font-medium tabular-nums">{kilobytes(values[selected])}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 text-xs text-muted-foreground">
        Total size, {encoding}.{kind === "log" && " Logarithmic scale, fitted to these sizes. It doesn't start at 0."}
      </p>
      <div data-scale={kind} className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div aria-hidden className="relative text-right text-[11px] text-muted-foreground tabular-nums">
          {/* The widest label sets the column's width, the rest are placed on it. */}
          {ticks.map((tick) => (
            <span key={tick} className="block h-0 overflow-hidden whitespace-nowrap">
              {axisKilobytes(tick)}
            </span>
          ))}
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2 leading-none whitespace-nowrap"
              style={{ top: `${y(tick)}%` }}
            >
              {axisKilobytes(tick)}
            </span>
          ))}
        </div>

        <div
          role="slider"
          tabIndex={0}
          aria-label="Stage"
          aria-orientation="horizontal"
          aria-valuemin={1}
          aria-valuemax={stages.length}
          aria-valuenow={selected + 1}
          aria-valuetext={`${stageName}. ${series.map(({ name, values }) => `${name} ${kilobytes(values[selected])}`).join(", ")}`}
          onKeyDown={onKeyDown}
          onPointerDown={pointAt}
          onPointerMove={pointAt}
          className="relative h-56 cursor-crosshair touch-pan-y rounded-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 @lg:h-72"
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className={`absolute inset-x-0 h-px ${tick === 0 ? "bg-muted-foreground/60" : "bg-border"}`}
              style={{ top: `${y(tick)}%` }}
            />
          ))}
          <span className="absolute inset-y-0 w-px bg-muted-foreground" style={{ left: `${x(selected)}%` }} />
          {/* The lines stretch with the plot. The markers are HTML, so they keep their shape. */}
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="chart-mark absolute inset-0 size-full overflow-visible"
          >
            {series.map(({ id, values }) => (
              <polyline
                key={id}
                points={values.map((value, stage) => `${x(stage)},${y(value)}`).join(" ")}
                fill="none"
                stroke={seriesColor(id)}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {series.map(({ id, values }) =>
            values.map((value, stage) => (
              <span
                key={`${id}-${stage}`}
                className="absolute flex -translate-1/2"
                style={{ left: `${x(stage)}%`, top: `${y(value)}%` }}
              >
                <Marker id={id} className="ring-2 ring-background" />
              </span>
            )),
          )}
        </div>

        {/* Nine names don't fit a phone, so it gets numbers and the line above names the stage. */}
        <ol aria-hidden className="col-start-2 mt-2 flex list-none text-center text-[11px] leading-[1.2] text-muted-foreground">
          {stages.map((label, stage) => (
            <li
              key={label}
              data-selected={stage === selected || undefined}
              className="min-w-0 flex-1 px-0.5 data-selected:font-medium data-selected:text-foreground"
            >
              <span className="@xl:hidden">{stage + 1}</span>
              <span className="hidden @xl:inline">{label}</span>
            </li>
          ))}
        </ol>
      </div>
    </ChartFrame>
  );
}
