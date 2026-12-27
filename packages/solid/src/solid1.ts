// The Solid calls the adapter makes that differ between Solid 1 and Solid 2,
// for Solid 1. See `solid2.ts`, which exports the same names with the same types.
import {
  createEffect,
  createSignal as signal,
  onCleanup,
  runWithOwner,
  sharedConfig,
  untrack,
  type Owner,
  type Signal,
} from "solid-js";

export { createMemo } from "solid-js";
export { isServer } from "solid-js/web";

/** What both majors take in a signal's options. Solid 1 has no owned-write check, so it ignores `ownedWrite`. */
interface SignalOptions<T> {
  readonly equals?: false | ((prev: T, next: T) => boolean);
  readonly ownedWrite?: boolean;
}

export const createSignal: <T>(value: T, options?: SignalOptions<T>) => Signal<T> = signal;

/** True while `hydrate` runs the component tree. */
export const isHydrating = (): boolean => sharedConfig.context != null;

/** Runs `fn` after the first render, before the effects made after this call. Never on the server. */
export { onMount as onMounted } from "solid-js";

/** Runs `fn` after each change of `source` is in the DOM, in the update that made it. Never on the server. */
export const onRendered = (source: () => unknown, fn: () => void): void => {
  createEffect(() => {
    source();
    untrack(fn);
  });
};

/** Returns a check that is true once `owner` is disposed. Solid 1 keeps no such flag, so a cleanup sets one. */
export function disposal(owner: Owner): () => boolean {
  let disposed = false;
  runWithOwner(owner, () =>
    onCleanup(() => {
      disposed = true;
    }),
  );
  return () => disposed;
}

/**
 * Runs `fn` and holds its writes until it returns. Solid 1 applies a write
 * outside a batch at once, so a render effect would rewrite the DOM before
 * `fn` reads it.
 */
export { batch } from "solid-js";
