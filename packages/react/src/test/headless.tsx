import { useEffect, useLayoutEffect, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import { fieldRows, type FieldRowsOptions, type RowsForm } from "../../../core/src/define/field-rows.js";
import { type HeadlessForm, mountForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import { type FieldsetError, type MountFieldRowsOptions, mountFields, type MountFieldsOptions } from "../../../core/src/define/with-output.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { Row, RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import type { SubmissionEngine } from "../../../core/src/submission/engine.js";
import { type AsyncChecks, createAsyncChecks } from "../../../core/src/validation/async.js";

/** Makes what a hook returns, given the engine and the row checks to use. */
type Mount<T> = (engine: SubmissionEngine, checks: AsyncChecks<Row>) => T;

/**
 * Calls `mount` with an engine and row checks that can be turned off and on
 * again. `dispose` can't do that, since it is final. They start connected, so
 * a child's first mount effects can submit and start checks.
 */
function createConnection<T>(engine: SubmissionEngine, mount: Mount<T>) {
  let connected = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const inner = createAsyncChecks<Row>();
  const checks: AsyncChecks<Row> = {
    ...inner,
    run: (row, check, apply) => (connected ? inner.run(row, check, apply) : Promise.resolve({ status: "cancelled" })),
  };
  const mounted = mount(gated, checks);
  return {
    mounted,
    connect(this: void) {
      connected = true;
    },
    /** Cancels the pending submission and row checks and refuses others until `connect`. The state stays. */
    disconnect(this: void) {
      // Set first, because cancelling notifies listeners and one of them may submit or start a check.
      connected = false;
      // Before the submission, whose status listeners may throw.
      inner.cancelAll();
      cancel?.();
    },
  };
}

/**
 * Makes a form on the first render and keeps it as long as React keeps the
 * component's state. `mount` runs only then, with an engine and row checks
 * this can turn off.
 *
 * React runs the same effect cleanups when it unmounts a component, when an
 * `Activity` hides it and when StrictMode mounts it twice, and doesn't say
 * which. So each of them cancels the pending submission and row checks and
 * refuses others, and keeps the state. If the effects run again, the form
 * takes them again but restarts none itself. A check that must resume belongs
 * in an effect. After an unmount they never run again, and a remount makes a
 * new form. In development, StrictMode also runs the effects twice when a
 * Suspense boundary shows its content again, and that cancels pending work.
 *
 * `dispose` is never called. `mountForm` installs no features, so it has
 * nothing more to clean up. The rows of `mountFields` keep their identity
 * while hidden, so `onStale` isn't called for them then, nor after an unmount.
 * An adapter for forms with features needs a way to stop and restart them, as
 * `onActive` does in 0.2.
 */
function useConnection<T>(engine: SubmissionEngine, mount: Mount<T>): T {
  const [{ mounted, connect, disconnect }] = useState(() => createConnection(engine, mount));
  // A layout effect, so that it runs before the children's effects, which may submit.
  useLayoutEffect(connect, [connect]);
  // Not the layout effect's cleanup, which also runs when a Suspense fallback
  // replaces the component. That must not cancel a submission or a check.
  useEffect(() => disconnect, [disconnect]);
  return mounted;
}

/** `mountForm` for a component. */
export function useHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<V, Awaited<Result>> {
  return useConnection(options.engine, (engine) => mountForm({ ...options, engine }, ...props).form);
}

/** `mountFields` for a component. With `rows: fieldRows()` the form has `rows`. */
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldRowsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): RowsForm<F, Result>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<FieldsetInput<F>, Awaited<Result>, FieldsetError>;
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> {
  return useConnection(options.engine, (engine) => mountFields({ ...options, engine }, ...props).form);
}

/**
 * `useFieldsForm` with `fieldRows()` and asynchronous checks of its rows. A
 * check is cancelled when its row is removed or edited, before `onStale` is
 * called, and when React disconnects the component.
 */
export function useCheckedRows<F extends Fieldset, Props, Result>(
  options: Omit<MountFieldsOptions<F, Props, Result>, "rows"> & FieldRowsOptions,
  ...props: ResolveArgs<Props>
): { readonly form: RowsForm<F, Result>["form"]; readonly checks: AsyncChecks<Row> } {
  return useConnection(options.engine, (engine, checks) => {
    const { onStale, ...rest } = options;
    const rows = fieldRows({
      onStale(row) {
        checks.cancel(row);
        onStale?.(row);
      },
    });
    return { form: mountFields({ ...rest, engine, rows }, ...props).form, checks };
  });
}

/** Subscribes the component to one field. */
export function useFieldState<T, E>(handle: StateHandle<T, E>): FieldState<T, E> {
  return useSyncExternalStore(handle.subscribe, handle.get, handle.get);
}

/** Subscribes the component to an array's items and rows, given the handle and the rows of the same field. */
export function useRows<T>(handle: Pick<StateHandle<unknown>, "subscribe">, rows: ArrayRows<T>): RowList<T> {
  return useSyncExternalStore(handle.subscribe, rows.get, rows.get);
}

/** Subscribes the component to the submission status alone. */
export function useSubmitStatus<Result>({ status }: Pick<HeadlessForm<unknown, Result>, "status">): SubmitStatus<Result> {
  return useSyncExternalStore(status.subscribe, status.get, status.get);
}
