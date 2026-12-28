/** A value that can be read and followed. A form, a field's handle, `status` of a form from `define` and what `select` returns are all one. */
export interface Readable<T> {
  /** Returns the current value, the same one until it changes. */
  get(this: void): T;
  /** Calls `listener` after the value may have changed. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
  /** Internal: the value before any change. The adapters render it on the server and hydrate with it. */
  readonly "~initial"?: (this: void) => T;
}

/**
 * Returns a part of `source`, or something computed from it, as a readable of
 * its own. Its listeners run only when the selected value changes.
 *
 * ```ts
 * const dirty = select(form, (state) => Object.keys(state.dirty).length > 0);
 * const stop = dirty.subscribe(() => showBadge(dirty.get()));
 * ```
 *
 * `selector` must be pure. It runs once for each state, so `get` returns the
 * same object until the state changes. `equals` compares two selected values,
 * by default with `Object.is`. While it returns true, `get` keeps returning
 * the earlier value. Pass one when `selector` makes a new object each time.
 *
 * It subscribes to `source` only while it has listeners of its own, so there
 * is nothing to dispose.
 */
export function select<T, S>(source: Readable<T>, selector: (state: T) => S, equals: (a: S, b: S) => boolean = Object.is): Readable<S> {
  // By state, so that a rolled back or an initial state still has the value it had before.
  const known = new WeakMap<object, { readonly value: S }>();
  let last: { readonly state: T; readonly value: S } | undefined;

  const read = (state: T): S => {
    if (last && Object.is(last.state, state)) return last.value;
    const key = typeof state === "object" && state !== null ? state : undefined;
    const old = key && known.get(key);
    let value: S;
    if (old) value = old.value;
    else {
      value = selector(state);
      if (last && equals(last.value, value)) value = last.value;
      if (key) known.set(key, { value });
    }
    last = { state, value };
    return value;
  };
  const get = () => read(source.get());

  return {
    get,
    "~initial": () => read((source["~initial"] ?? source.get)()),
    subscribe(listener) {
      let seen = get();
      return source.subscribe(() => {
        const next = get();
        if (Object.is(next, seen)) return;
        seen = next;
        listener();
      });
    },
  };
}
