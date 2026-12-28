import type { StoreBinding } from "../../../index.js";

/** A store of an app, with what a test needs to change and read it. */
export interface Outside<T> {
  readonly binding: Pick<StoreBinding<T>, "get" | "subscribe"> & { readonly set: (this: void, value: T) => void };
  readonly read: () => T;
  readonly change: (value: T) => void;
  /** Lets the store tell its listeners. */
  readonly settle: () => void;
}

/** Calls its listeners during each write, as a Zustand store does. */
export function syncStore<T>(start: T): Outside<T> {
  let value = start;
  const listeners = new Set<() => void>();
  const read = () => value;
  const change = (next: T) => {
    value = next;
    for (const listener of listeners) listener();
  };
  return {
    binding: {
      get: read,
      set: change,
      subscribe(listener) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    },
    read,
    change,
    settle: () => {},
  };
}

/**
 * Holds writes back until `settle`, as a store with batched effects does, and
 * then calls its listeners once for all of them. A new listener is also called
 * by the next `settle`. The binding's `get` returns a write that is waiting,
 * and `read` doesn't.
 */
export function batchedStore<T>(start: T): Outside<T> {
  let value = start;
  let pending = start;
  // Those to call, which are all of them after a write.
  const waiting = new Set<() => void>();
  const listeners = new Set<() => void>();
  const change = (next: T) => {
    pending = next;
    for (const listener of listeners) waiting.add(listener);
  };
  return {
    binding: {
      get: () => pending,
      set: change,
      subscribe(listener) {
        listeners.add(listener);
        waiting.add(listener);
        return () => {
          listeners.delete(listener);
          waiting.delete(listener);
        };
      },
    },
    read: () => value,
    change,
    settle() {
      value = pending;
      while (waiting.size > 0) {
        const called = [...waiting];
        waiting.clear();
        for (const listener of called) if (listeners.has(listener)) listener();
        value = pending;
      }
    },
  };
}
