import { useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import { type HeadlessForm, mountForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";

/**
 * Holds the form of one component. The component's subscription keeps it
 * alive. Ending the subscription disposes the form, which is final, so
 * subscribing again makes a new one.
 */
function createOwner<Form>(make: () => { readonly form: Form; dispose(this: void): void }) {
  let mounted = make();
  let disposed = false;
  return {
    get: () => mounted.form,
    subscribe(this: void, changed: () => void) {
      if (disposed) {
        mounted = make();
        disposed = false;
        changed();
      }
      return () => {
        disposed = true;
        mounted.dispose();
      };
    },
  };
}

/**
 * Makes a form on the first render and disposes it on unmount. The options and
 * props are read on the first render only. React also ends subscriptions when
 * StrictMode mounts a component twice and when an `Activity` hides it. Both
 * then get a new form with the starting values, so don't keep an earlier one.
 */
export function useHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<V, Awaited<Result>> {
  const [owner] = useState(() => createOwner(() => mountForm(options, ...props)));
  return useSyncExternalStore(owner.subscribe, owner.get, owner.get);
}

/** Subscribes the component to one field. */
export function useFieldState<T>(handle: StateHandle<T>): FieldState<T> {
  return useSyncExternalStore(handle.subscribe, handle.get, handle.get);
}

/** Subscribes the component to the submission status alone. */
export function useSubmitStatus<V, Result>({ status }: HeadlessForm<V, Result>): SubmitStatus<Result> {
  return useSyncExternalStore(status.subscribe, status.get, status.get);
}
