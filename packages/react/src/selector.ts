import { type Readable, select } from "@lunarhue/forms-core";
import { createElement, Fragment, type ReactElement, type ReactNode, useEffect, useMemo, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";

/** The value a component last committed, so that an inline selector, new on every render, can keep it. */
class Committed<S> {
  private last: { readonly value: S } | undefined;

  record(value: S): void {
    this.last = { value };
  }

  /** Returns the committed value if it equals `next`, and `next` otherwise. */
  keep(next: S, equals: (a: S, b: S) => boolean): S {
    return this.last && equals(this.last.value, next) ? this.last.value : next;
  }
}

/** The snapshots of `source` for `useSyncExternalStore`. */
function snapshots<T, S>(source: Readable<T>, selector: (state: T) => S, equals: (a: S, b: S) => boolean, committed: Committed<S>) {
  const selected = select(source, selector, equals);
  const initial = selected["~initial"] ?? selected.get;
  return {
    get: () => committed.keep(selected.get(), equals),
    initial: () => committed.keep(initial(), equals),
  };
}

/**
 * Reads a part of a form, a field's handle, `form.status` or another
 * readable, and re-renders the component only when that part changes.
 *
 * ```tsx
 * const total = useSelector(form, (state) => state.values.price * state.values.count);
 * const saving = useSelector(form.status, ({ status }) => status === "submitting");
 * ```
 *
 * `selector` must be pure. It may be inline and read props. `equals` compares
 * two selected values, by default with `Object.is`. Pass one when `selector`
 * makes a new object each time, or every change of the source re-renders.
 *
 * Server rendering and hydration use the initial snapshot when the source supplies one.
 */
export function useSelector<T, S>(source: Readable<T>, selector: (state: T) => S, equals: (a: S, b: S) => boolean = Object.is): S {
  const [committed] = useState(() => new Committed<S>());
  const { get, initial } = useMemo(() => snapshots(source, selector, equals, committed), [source, selector, equals, committed]);
  // The source's own `subscribe`, so that a new inline selector doesn't subscribe again.
  const value = useSyncExternalStore(source.subscribe, get, initial);
  useEffect(() => committed.record(value), [committed, value]);
  return value;
}

export interface SubscribeProps<T, S> {
  readonly source: Readable<T>;
  readonly select: (state: T) => S;
  /** Compares two selected values. `Object.is` by default. */
  readonly equals?: ((a: S, b: S) => boolean) | undefined;
  readonly children: (value: S) => ReactNode;
}

/**
 * `useSelector` as a component. A change re-renders only its children, not
 * the component it is in.
 *
 * ```tsx
 * <Subscribe source={form.status} select={({ status }) => status === "submitting"}>
 *   {(saving) => <button disabled={saving}>Save</button>}
 * </Subscribe>
 * ```
 */
export function Subscribe<T, S>({ source, select: selector, equals, children }: SubscribeProps<T, S>): ReactElement {
  // In a fragment, since React before 18 refuses a component that returns undefined.
  return createElement(Fragment, null, children(useSelector(source, selector, equals)));
}
