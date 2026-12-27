import type { Readable } from "@lunarhue/forms-core";
import { createMemo } from "#solid";
import { type createComponent, getOwner } from "solid-js";
import { snapshotReader } from "./reader.js";

/** What a component returns, in both Solid majors. */
type SolidElement = ReturnType<typeof createComponent>;

/** What a selection reads: a form, a handle or another readable, or an accessor such as `form.status`. */
export type SelectionSource<T> = Readable<T> | (() => T);

/**
 * Returns an accessor of a part of a form, a field's handle, `form.status` or
 * any other readable or accessor. It updates only when that part changes.
 *
 * ```tsx
 * const total = createSelection(form, (state) => state.values.price * state.values.count);
 * const saving = createSelection(form.status, ({ status }) => status === "submitting");
 * ```
 *
 * `selector` must be pure. Signals it reads are tracked. `equals` compares two
 * selected values, by default with `Object.is`. Pass one when `selector` makes
 * a new object each time, or every change of the source updates the accessor.
 *
 * Call it in a component body or another owner, whose disposal ends the
 * subscription. With no owner it selects from the current state on each call.
 * It keeps the source it was given. The server render and hydration use the
 * initial snapshot when the source supplies one.
 */
export function createSelection<T, S>(
  source: SelectionSource<T>,
  selector: (state: T) => S,
  equals: (a: S, b: S) => boolean = Object.is,
): () => S {
  const read = typeof source === "function" ? source : snapshotReader(source.get, source["~initial"] ?? source.get, source.subscribe);
  if (getOwner() === null) return () => selector(read());
  // Compared here, since the two majors take a memo's `equals` in different places. On the server too, for its hydration id.
  return createMemo<S>((previous) => {
    const next = selector(read());
    return previous !== undefined && equals(previous, next) ? previous : next;
  });
}

export interface SubscribeProps<T, S> {
  readonly source: SelectionSource<T>;
  readonly select: (state: T) => S;
  /** Compares two selected values. `Object.is` by default. */
  readonly equals?: ((a: S, b: S) => boolean) | undefined;
  /** Called once, with an accessor of the selected value. */
  readonly children: (value: () => S) => SolidElement;
}

/**
 * `createSelection` as a component. Given another `source`, it reads that one instead.
 *
 * ```tsx
 * <Subscribe source={form.status} select={({ status }) => status === "submitting"}>
 *   {(saving) => <button disabled={saving()}>Save</button>}
 * </Subscribe>
 * ```
 */
export function Subscribe<T, S>(props: SubscribeProps<T, S>): SolidElement {
  const selection = createMemo(() =>
    createSelection<T, S>(
      props.source,
      (state) => props.select(state),
      (a, b) => (props.equals ?? Object.is)(a, b),
    ),
  );
  return props.children(() => selection()());
}
