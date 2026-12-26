import { useEffect, useLayoutEffect, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import { type HeadlessForm, type MountedForm, mountForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import type { FieldTimingConnection, FieldTimingSource, Timed, TimedHandle } from "../../../core/src/define/field-timing.js";
import {
  type FieldsetError,
  type MountFieldRowsOptions,
  mountFields,
  type MountFieldsOptions,
  type MountTimedOptions,
} from "../../../core/src/define/with-output.js";
import { fieldRows, type FieldRowsOptions, type RowsForm } from "../../../core/src/define/field-rows.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { Row, RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import type { FormKey } from "../../../core/src/internal/form-state.js";
import type { SubmissionEngine } from "../../../core/src/submission/engine.js";
import { type AsyncChecks, createAsyncChecks } from "../../../core/src/validation/async.js";
import { markChecked } from "../../../core/src/validation/timing.js";

/** What a hook mounts its form with. */
interface Connection {
  /** The given engine, which refuses submissions while disconnected. */
  readonly engine: SubmissionEngine;
  readonly isConnected: () => boolean;
  /** Calls `stop` on every disconnect, before the pending submission is cancelled. If it throws, that still happens. */
  readonly onDisconnect: (stop: () => void) => void;
}

/**
 * Calls `mount` with a connection that can be turned off and on again.
 * `dispose` can't do that, since it is final. It starts connected, so a
 * child's first mount effects can submit.
 */
function createConnection<T>(engine: SubmissionEngine, mount: (connection: Connection) => T) {
  let connected = true;
  const stops: (() => void)[] = [];
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const mounted = mount({
    engine: gated,
    isConnected: () => connected,
    onDisconnect: (stop) => { stops.push(stop); },
  });
  return {
    mounted,
    connect(this: void) {
      connected = true;
    },
    /** Cancels the pending work and refuses more until `connect`. The state stays. */
    disconnect(this: void) {
      // Set first, because cancelling notifies listeners and one of them may submit or start other work.
      connected = false;
      try {
        for (const stop of stops) stop();
      } finally {
        cancel?.();
      }
    },
  };
}

/**
 * Makes a form on the first render and keeps it as long as React keeps the
 * component's state. `mount` runs only then, with a connection this can turn off.
 *
 * React runs the same effect cleanups when it unmounts a component, when an
 * `Activity` hides it and when StrictMode mounts it twice, and doesn't say
 * which. So each of them cancels the pending submission and any row or timed
 * checks, refuses others, and keeps the state. If the effects run again, the form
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
function useConnection<T>(engine: SubmissionEngine, mount: (connection: Connection) => T): T {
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
  return useConnection(options.engine, ({ engine }) => mountForm({ ...options, engine }, ...props).form);
}

/**
 * `source` for a form that React can disconnect. A disconnect cancels the
 * pending checks, delayed ones included, and the fields keep the issues they
 * had. While disconnected, an edit or a blur writes without checking and
 * `validate` returns `cancelled`, as after `dispose`. Which fields had their
 * first check stays, so the first edit after a reconnect checks them again.
 */
function connectTiming(source: FieldTimingSource, { isConnected, onDisconnect }: Connection): FieldTimingSource {
  return <F extends Fieldset>(fields: F): FieldTimingConnection<F> => {
    type Values = FieldsetInput<F>;
    const timing = source(fields);
    return {
      startSubmit: timing.startSubmit,
      wrapState(given) {
        onDisconnect(() => {
          const pending = [...(given.aside.current ?? [])].flatMap(([key, mark]) => (mark ? [key] : []));
          // Without its mark a check is superseded. The end of the `run` aborts it and tells the `pending` listeners.
          if (pending.length > 0) given.run(() => markChecked(given, pending));
        });
        const timed = timing.wrapState(given);
        return {
          ...timed,
          setValue: (key, value, write) => { (isConnected() ? timed : given).setValue(key, value, write); },
        };
      },
      extend(mounted) {
        const { form, dispose } = timing.extend(mounted);
        const handles = new Map<string, object>();
        const field = <K extends FormKey<Values>>(key: K) => {
          let handle = handles.get(key);
          if (!handle) {
            const inner = form.field(key);
            const handleBlur = () => { if (isConnected()) inner.handleBlur(); else inner.setTouched(); };
            handles.set(key, (handle = { ...inner, handleBlur }));
          }
          // The map has under each key the handle that was made for it.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          return handle as TimedHandle<Values[K]>;
        };
        const validate = (keys: readonly (keyof F & string)[] = Object.keys(fields)) =>
          isConnected() ? form.validate(keys) : { status: "cancelled" };
        return {
          // The overloads give the output of `keys`, which this passes on.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          form: { ...form, field, validate: validate as typeof form.validate },
          dispose,
        };
      },
    };
  };
}

/**
 * `mountFields` for a component. With `rows: fieldRows()` the form has `rows`.
 * With `timing: fieldTiming()` it has `validate`, and its handles `handleBlur`.
 * Only then does it wrap the checks, so the other forms don't pay for it.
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
  return useConnection(options.engine, (connection) => {
    const timing = options.timing && connectTiming(options.timing, connection);
    return mountFields({ ...options, engine: connection.engine, timing }, ...props).form;
  });
}

/**
 * `useFieldsForm` with `fieldRows()` and asynchronous checks of its rows. A
 * check is cancelled when its row is removed or edited, before `onStale` is
 * called, and when React disconnects the component. Only this hook makes
 * checks, so the plain ones don't pay for them.
 */
export function useCheckedRows<F extends Fieldset, Props, Result>(
  options: Omit<MountFieldsOptions<F, Props, Result>, "rows"> & FieldRowsOptions,
  ...props: ResolveArgs<Props>
): { readonly form: RowsForm<F, Result>["form"]; readonly checks: AsyncChecks<Row> } {
  return useConnection(options.engine, ({ engine, isConnected, onDisconnect }) => {
    const { onStale, ...rest } = options;
    const inner = createAsyncChecks<Row>();
    onDisconnect(inner.cancelAll);
    const checks: AsyncChecks<Row> = {
      ...inner,
      run: (row, check, apply) => (isConnected() ? inner.run(row, check, apply) : Promise.resolve({ status: "cancelled" })),
    };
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

/** Subscribes the component to whether one field has a pending check, and to nothing else of the field. */
export function useFieldPending({ pending }: Pick<TimedHandle<unknown>, "pending">): boolean {
  return useSyncExternalStore(pending.subscribe, pending.get, pending.get);
}

/** Subscribes the component to an array's items and rows, given the handle and the rows of the same field. */
export function useRows<T>(handle: Pick<StateHandle<unknown>, "subscribe">, rows: ArrayRows<T>): RowList<T> {
  return useSyncExternalStore(handle.subscribe, rows.get, rows.get);
}

/** Subscribes the component to the submission status alone. */
export function useSubmitStatus<Result>({ status }: Pick<HeadlessForm<unknown, Result>, "status">): SubmitStatus<Result> {
  return useSyncExternalStore(status.subscribe, status.get, status.get);
}
