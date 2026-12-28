// The Solid calls the adapter makes that differ between Solid 1 and Solid 2,
// for Solid 2. The adapter imports them from `#solid`, which package.json
// maps to this file, or to `solid1.ts` under the `@lunarhue/solid1`
// condition. The build compiles the adapter once with each, into `dist` and
// `dist/v1`, so each copy imports only its own Solid. Both files export the
// same names with the same types, and everything else the adapter imports
// from `solid-js` is the same in both majors.
import type { DefinitionInstance, HeadlessForm } from "@lunarhue/forms-core";
import type { Component, Context, createComponent, Owner } from "solid-js";

export { isServer } from "@solidjs/web";
export { createMemo, createSignal, isHydrating, merge, omit } from "solid-js";
import { createEffect, isDisposed } from "solid-js";

type SolidElement = ReturnType<typeof createComponent>;

/** Returns a check that is true once `owner` is disposed. */
export const disposal = (owner: Owner): (() => boolean) => () => isDisposed(owner);

/** Returns the form of `instance`. Solid 2 holds every write until the next flush, so its commits need no batch. */
export const batched = (instance: DefinitionInstance): HeadlessForm<unknown, unknown> =>
  // `define` mounts a headless form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  instance.form as HeadlessForm<unknown, unknown>;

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

/** Returns the component that provides `context`, which in Solid 2 is the context itself. */
export const provider = <T>(context: Context<T>): Component<{ readonly value: T; readonly children: SolidElement }> => context;
