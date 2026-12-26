import { useEffect, useLayoutEffect, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import type { RowsForm } from "../../../core/src/define/field-rows.js";
import { type HeadlessForm, type MountedForm, mountForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import type { Timed } from "../../../core/src/define/field-timing.js";
import {
  type FieldsetError,
  type MountFieldRowsOptions,
  mountFields,
  type MountFieldsOptions,
  type MountTimedOptions,
} from "../../../core/src/define/with-output.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import type { SubmissionEngine } from "../../../core/src/submission/engine.js";

/**
 * Makes a form whose submissions can be turned off and on again. `dispose`
 * can't do that, since it is final. The form is made connected, so a child's
 * first mount effects can submit.
 */
function createConnection<Form>(engine: SubmissionEngine, mount: (engine: SubmissionEngine) => { readonly form: Form }) {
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
  const { form } = mount(gated);
  return {
    form,
    connect(this: void) {
      connected = true;
    },
    /** Cancels the pending submission and refuses others until `connect`. The state stays. */
    disconnect(this: void) {
      // Set first, because cancelling notifies listeners and one of them may submit.
      connected = false;
      cancel?.();
    },
  };
}

/**
 * Makes a form on the first render and keeps it as long as React keeps the
 * component's state. `mount` runs only then, with an engine this can turn off.
 *
 * React runs the same effect cleanups when it unmounts a component, when an
 * `Activity` hides it and when StrictMode mounts it twice, and doesn't say
 * which. So each of them cancels the pending submission and refuses others,
 * and keeps the state. If the effects run again, the form takes submissions
 * again. After an unmount they never do, and a remount makes a new form.
 * In development, StrictMode also runs the effects twice when a Suspense
 * boundary shows its content again, and that cancels a pending submission.
 *
 * `dispose` is never called. `mountForm` installs no features, so it has
 * nothing more to clean up. The rows of `mountFields` keep their identity
 * while hidden, but `onStale` isn't called for them after an unmount. An
 * adapter for forms with features needs a way to stop and restart them, as
 * `onActive` does in 0.2.
 */
function useConnection<Form>(engine: SubmissionEngine, mount: (engine: SubmissionEngine) => { readonly form: Form }): Form {
  const [{ form, connect, disconnect }] = useState(() => createConnection(engine, mount));
  // A layout effect, so that it runs before the children's effects, which may submit.
  useLayoutEffect(connect, [connect]);
  // Not the layout effect's cleanup, which also runs when a Suspense fallback
  // replaces the component. That must not cancel a submission.
  useEffect(() => disconnect, [disconnect]);
  return form;
}

/** `mountForm` for a component. */
export function useHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): HeadlessForm<V, Awaited<Result>> {
  return useConnection(options.engine, (engine) => mountForm({ ...options, engine }, ...props));
}

/**
 * `mountFields` for a component. With `rows: fieldRows()` the form has `rows`.
 * With `timing: fieldTiming()` it has `validate`, and its handles `handleBlur`.
 */
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldRowsOptions<F, Props, Result> & MountTimedOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): Timed<F, RowsForm<F, Result>>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountTimedOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>["form"];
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
  return useConnection(options.engine, (engine) => mountFields({ ...options, engine }, ...props));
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
