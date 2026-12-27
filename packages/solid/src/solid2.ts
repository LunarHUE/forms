// The Solid calls the adapter makes that differ between Solid 1 and Solid 2,
// for Solid 2. The adapter imports them from `#solid`, which package.json
// maps to this file, or to `solid1.ts` under the `@lunarhue/solid1`
// condition. The build compiles the adapter once with each, into `dist` and
// `dist/v1`, so each copy imports only its own Solid. Both files export the
// same names with the same types, and everything else the adapter imports
// from `solid-js` is the same in both majors.
import type { Owner } from "solid-js";

export { isServer } from "@solidjs/web";
export { createMemo, createSignal, isHydrating } from "solid-js";
import { createEffect, isDisposed } from "solid-js";

/** Returns a check that is true once `owner` is disposed. */
export const disposal = (owner: Owner): (() => boolean) => () => isDisposed(owner);

/**
 * Runs `fn`. Solid 2 already holds every write until the next flush, so the
 * DOM doesn't change under code that reads it right after a write.
 */
export const batch = <T>(fn: () => T): T => fn();

/**
 * Runs `fn` after the first render, before the effects made after this call. Never on the server, but it takes
 * a hydration id there too. Not `onSettled`, which runs after every effect.
 */
export const onMounted = (fn: () => void): void => {
  createEffect(() => {}, fn);
};

/** Runs `fn` after each change of `source` is in the DOM, in the flush that made it. Takes a hydration id, as `onMounted` does. */
export const onRendered = (source: () => unknown, fn: () => void): void => {
  createEffect(source, () => fn());
};
