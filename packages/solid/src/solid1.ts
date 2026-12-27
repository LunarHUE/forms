// The Solid calls the adapter makes that differ between Solid 1 and Solid 2,
// for Solid 1. See `solid2.ts`, which exports the same names with the same types.
import type { DefinitionInstance, HeadlessForm } from "@lunarhue/forms-core";
import {
  batch,
  createEffect,
  createSignal as signal,
  onCleanup,
  runWithOwner,
  sharedConfig,
  splitProps,
  untrack,
  type Component,
  type Context,
  type JSX,
  type Owner,
  type Signal,
} from "solid-js";

export { createMemo, mergeProps as merge } from "solid-js";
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
 * Returns the form of `instance` with its commits batched. Core calls the
 * listeners of a commit one by one, and Solid 1 applies a write outside a
 * batch at once, so it would run effects between them.
 */
export function batched(instance: DefinitionInstance): HeadlessForm<unknown, unknown> {
  instance["~batch"]?.(batch);
  // `define` mounts a headless form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = instance.form as HeadlessForm<unknown, unknown>;
  return {
    ...form,
    run: (fn) => batch(() => form.run(fn)),
    reset: (options) => batch(() => form.reset(options)),
  };
}

/** Returns `props` without `key`, still reactive. */
export const omit = (props: Record<string, unknown>, key: string): Record<string, unknown> => splitProps(props, [key])[1];

/** Returns the component that provides `context`. */
export const provider = <T>(context: Context<T>): Component<{ readonly value: T; readonly children: JSX.Element }> => context.Provider;
