import { type ProbeSource, startSourceProbe, testIds } from "@lunarhue/forms-e2e/contract";
import * as solid from "solid-js";
import { onCleanup } from "solid-js";

type Stop = (() => void) | undefined;

/**
 * Runs `start` once the page has hydrated, and its result when the owner is
 * disposed. Solid 2 calls that `onSettled`. Solid 1 has no `onSettled`, and
 * its `onMount` runs at the same point but ignores what it returns.
 */
const { onSettled, onMount } = solid as {
  readonly onSettled?: (start: () => Stop) => void;
  readonly onMount?: (fn: () => void) => void;
};
const afterHydration: (start: () => Stop) => void =
  onSettled ??
  ((start) =>
    onMount?.(() => {
      const stop = start();
      if (stop !== undefined) onCleanup(stop);
    }));

interface SourceProbeProps {
  readonly source: ProbeSource;
}

/** The state probe of a form, started once the page has hydrated. */
export function SourceProbe(props: SourceProbeProps) {
  let element: HTMLPreElement | undefined;
  afterHydration(() => (element ? startSourceProbe(element, props.source) : undefined));
  return (
    <pre
      ref={(pre) => {
        element = pre;
      }}
      data-testid={testIds.probe}
    />
  );
}
