import { type RefObject, useEffect, useLayoutEffect, useState } from "react";
import { useSyncExternalStore } from "#lunarhue/react";
// Relative, because core doesn't export the 0.3 form yet.
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import {
  type Featured,
  type FeaturesOption,
  type HeadlessForm,
  type LooseFeatures,
  type MountedForm,
  mountForm,
  type MountFormOptions,
  type SubmitStatus,
} from "../../../core/src/define/headless.js";
import type { FieldTimingConnection, FieldTimingSource, Timed, TimedHandle } from "../../../core/src/define/field-timing.js";
import {
  type FieldsetError,
  type MountFieldRowsOptions,
  mountFields,
  type MountFieldsOptions,
  type MountTimedOptions,
} from "../../../core/src/define/with-output.js";
import { fieldRows, type FieldRowsOptions, type RowsForm } from "../../../core/src/define/field-rows.js";
import type { NoFeatures } from "../../../core/src/features/plan.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { Row, RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import { own, sameEntries, sameList } from "../../../core/src/internal/equality.js";
import { type FormKey, type FormState, type FormStateSnapshot, listAt } from "../../../core/src/internal/form-state.js";
import type { SubmissionEngine } from "../../../core/src/submission/engine.js";
import { type AsyncChecks, createAsyncChecks } from "../../../core/src/validation/async.js";

/**
 * What this needs from a feature named `connection`. Written out here, so that
 * a substitute works and no form bundles core's `connection()` through this.
 */
interface Connectable {
  connect(this: void): void;
  disconnect(this: void): void;
}

/** The APIs of a form's features. Any names will do, but a `connection` must be one that this can drive. */
interface AdapterFeatures {
  readonly connection?: Connectable;
  readonly [name: string]: unknown;
}

/** Something a hook reads through `useSyncExternalStore`. */
interface Readable {
  get(this: void): unknown;
}

/** The parts of a form that the hooks subscribe to. */
interface Subscribable {
  get(this: void): Pick<FormStateSnapshot<object, unknown>, "values" | "dirty" | "touched" | "errors">;
  field(this: void, key: string): { get(this: void): object };
  readonly status: Readable;
  /** Undefined for a field without rows, whatever the form's type says. */
  rows?(this: void, key: string): (Readable & Pick<ArrayRows<unknown>, "~tracking">) | undefined;
}

/**
 * Reads what each `get` returned when its form was made, which is what the
 * server rendered. A Suspense boundary may hydrate long after the form, when
 * the current state no longer fits its HTML. By `get`, since a copy of a
 * handle still has the same one.
 */
const initial = new WeakMap<Readable["get"], () => unknown>();

/** Makes `read` the initial state of `source`. It runs at most once, and only if a component hydrates with it. */
function setInitial({ get }: Readable, read: () => unknown) {
  if (initial.has(get)) return;
  let kept: { readonly state: unknown } | undefined;
  initial.set(get, () => (kept ??= { state: read() }).state);
}

/** For `useSyncExternalStore`, which reads it on the server and to hydrate, then goes on with `get`. */
function initialOf<T>(get: () => T): () => T;
function initialOf(get: () => unknown) {
  return initial.get(get) ?? get;
}

/**
 * `mounted` with a form that sets the initial state of each handle and of
 * each array's rows when it is asked for them. It makes none itself, and
 * keeps only the first snapshot, from which it can tell them all.
 */
function withInitial<T extends { readonly form: object }>(mounted: T): T {
  const { get, field, status, rows }: Partial<Subscribable> = mounted.form;
  if (!get || !field || !status) return mounted;
  const first = get();
  const firstStatus = status.get();
  setInitial(status, () => firstStatus);
  const members = {
    field(key: string) {
      const handle = field(key);
      setInitial(handle, () => {
        const state = {
          value: own(first.values, key),
          dirty: own(first.dirty, key) === true,
          touched: own(first.touched, key) === true,
          errors: listAt(first.errors, key),
        };
        const now = handle.get();
        // The same object when nothing changed, so that the component doesn't render again after it hydrates.
        return sameEntries(now, state, (a, b) => Object.is(a, b) || sameList(a, b)) ? now : state;
      });
      return handle;
    },
    ...(rows && {
      rows(key: string) {
        const list = rows(key);
        if (list) setInitial(list, () => list["~tracking"].listOf(first));
        return list;
      },
    }),
  };
  return Object.assign({}, mounted, { form: Object.assign({}, mounted.form, members) });
}

/** What a hook mounts its form with. */
interface Connection {
  /** The given engine, which refuses submissions while disconnected. */
  readonly engine: SubmissionEngine;
  readonly isConnected: () => boolean;
  /** Calls `stop` on every disconnect, before the pending submission is cancelled. If it throws, that still happens. */
  readonly onDisconnect: (stop: () => void) => void;
  /** Calls `read` once, when the form and its features are made. */
  readonly onMounted: (read: () => void) => void;
}

/** Runs every task, even after one throws, then throws the first error. */
function runAll(tasks: readonly (() => void)[]) {
  let thrown: { readonly error: unknown } | undefined;
  for (const task of tasks) {
    try {
      task();
    } catch (error) {
      thrown ??= { error };
    }
  }
  if (thrown) throw thrown.error;
}

/** The form's `connection` feature, found by name. The hooks' types check that it is one. */
function connectionOf(form: object): Connectable | undefined {
  const { connection }: { readonly connection?: Connectable } = form;
  return connection;
}

/**
 * Calls `mount` with a connection that can be turned off and on again.
 * `dispose` can't do that, since it is final. It starts connected, so a
 * child's first mount effects can submit. The form's `connection` feature, if
 * it has one, starts its resources only at the first `connect`.
 */
function createConnection<T extends { readonly form: object }>(engine: SubmissionEngine, mount: (connection: Connection) => T) {
  let connected = true;
  const stops: (() => void)[] = [];
  const reads: (() => void)[] = [];
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const mounted = withInitial(mount({
    engine: gated,
    isConnected: () => connected,
    onDisconnect: (stop) => { stops.push(stop); },
    onMounted: (read) => { reads.push(read); },
  }));
  for (const read of reads) read();
  const features = connectionOf(mounted.form);
  /** Cancels the pending work and refuses more until `connect`. The state stays. */
  const disconnect = () => {
    // Set first, because cancelling notifies listeners and one of them may submit or start other work.
    connected = false;
    // The features last, so they still work when the cancellation is published, as in `dispose`.
    runAll([...stops, () => cancel?.(), () => features?.disconnect()]);
  };
  return {
    mounted,
    connect(this: void) {
      // Set first, because a resource may submit as it starts.
      connected = true;
      // If one throws, React removes the component and runs `disconnect` as for any other.
      features?.connect();
    },
    disconnect,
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
 * A feature named `connection` is connected and disconnected with the form, so
 * the resources that others added to it stop and restart. A render that React
 * drops runs the features' setups, but starts no resource.
 *
 * `dispose` is never called, and neither is what a setup gives `onCleanup`. So
 * a feature must hold its resources through `connection`. The rows of
 * `mountFields` keep their identity while hidden, so `onStale` isn't called for
 * them then, nor after an unmount.
 */
function useConnection<T extends { readonly form: object }>(engine: SubmissionEngine, mount: (connection: Connection) => T): T {
  const [{ mounted, connect, disconnect }] = useState(() => createConnection(engine, mount));
  // A layout effect, so that it runs before the children's effects, which may submit.
  useLayoutEffect(connect, [connect]);
  // Not the layout effect's cleanup, which also runs when a Suspense fallback
  // replaces the component. That must not cancel a submission or a check.
  useEffect(() => disconnect, [disconnect]);
  return mounted;
}

/** `mountForm` for a component. Its `features` are added once for each form it makes. */
export function useHeadlessForm<V extends object, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFormOptions<V, Props, Result> & FeaturesOption<MountedForm<V, Result>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<V, Result>, Features>["form"];
export function useHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result> & FeaturesOption<MountedForm<V, Result>, object>,
  ...props: ResolveArgs<Props>
): HeadlessForm<V, Awaited<Result>> {
  return useConnection(options.engine, ({ engine }) => mountForm({ ...options, engine }, ...props)).form;
}

/**
 * `source` for a form that React can disconnect. A disconnect cancels the
 * pending checks, delayed ones included, and the fields keep the issues they
 * had. While disconnected, an edit or a blur writes without checking and
 * `validate` returns `cancelled`, as after `dispose`. Which fields had their
 * first check stays, so the first edit after a reconnect checks them again.
 */
function connectTiming(source: FieldTimingSource, { isConnected, onDisconnect, onMounted }: Connection): FieldTimingSource {
  return <F extends Fieldset>(fields: F): FieldTimingConnection<F> => {
    type Values = FieldsetInput<F>;
    const timing = source(fields);
    onDisconnect(timing.cancel);
    // The checks that a feature started as the form was made. `pending` isn't in the form's snapshot.
    let started: readonly string[] = [];
    let checks: FormState<Values>["aside"] | undefined;
    return {
      ...timing,
      wrapState(given) {
        checks = given.aside;
        const timed = timing.wrapState(given);
        return {
          ...timed,
          setValue: (key, value, write) => { (isConnected() ? timed : given).setValue(key, value, write); },
        };
      },
      extend(mounted) {
        const { form, dispose } = timing.extend(mounted);
        const handles = new Map<string, object>();
        // Only a field that has a check is asked, so the others stay without a handle.
        onMounted(() => {
          started = Object.keys(fields).filter((key) => checks?.current?.get(key) && form.field(key).pending.get());
        });
        const field = <K extends FormKey<Values>>(key: K) => {
          let handle = handles.get(key);
          if (!handle) {
            const inner = form.field(key);
            setInitial(inner.pending, () => started.includes(key));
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
 * `features` works as in `useHeadlessForm`, on the form with its rows and timed handles.
 */
export function useFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> & MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, RowsForm<F, Result>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, RowsForm<F, Result>>, Features>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>, Features>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> &
    FeaturesOption<RowsForm<F, Result>, Features>,
  ...props: ResolveArgs<Props>
): Featured<RowsForm<F, Result>, Features>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldsOptions<F, Props, Result> &
    FeaturesOption<MountedForm<FieldsetInput<F>, Result, FieldsetError>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<FieldsetInput<F>, Result, FieldsetError>, Features>["form"];
export function useFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result> & { readonly features?: LooseFeatures | undefined },
  ...props: ResolveArgs<Props>
): HeadlessForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> {
  return useConnection(options.engine, (connection) => {
    const timing = options.timing && connectTiming(options.timing, connection);
    // The overloads typed it for the form that `rows` and `timing` give.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const features = options.features as FeaturesOption<MountedForm<FieldsetInput<F>, Result, FieldsetError>, object>["features"];
    return mountFields({ ...options, engine: connection.engine, timing, features }, ...props);
  }).form;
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
  return useSyncExternalStore(handle.subscribe, handle.get, initialOf(handle.get));
}

/** Subscribes the component to whether one field has a pending check, and to nothing else of the field. */
export function useFieldPending({ pending }: Pick<TimedHandle<unknown>, "pending">): boolean {
  return useSyncExternalStore(pending.subscribe, pending.get, initialOf(pending.get));
}

/** Subscribes the component to an array's items and rows, given the handle and the rows of the same field. */
export function useRows<T>(handle: Pick<StateHandle<unknown>, "subscribe">, rows: ArrayRows<T>): RowList<T> {
  return useSyncExternalStore(handle.subscribe, rows.get, initialOf(rows.get));
}

/** Subscribes the component to the submission status alone. */
export function useSubmitStatus<Result>({ status }: Pick<HeadlessForm<unknown, Result>, "status">): SubmitStatus<Result> {
  return useSyncExternalStore(status.subscribe, status.get, initialOf(status.get));
}

/**
 * Calls `onTyped` with the text of a controlled input that hydrated with other
 * text than `value`, what it rendered. The user typed it before React listened,
 * so no change event reports it, and the next render would erase it. After
 * hydration React keeps the two equal, so then this does nothing.
 *
 * The form may have changed since the server rendered `value`. `onTyped`
 * decides whether the text still counts.
 */
export function useTypedText(input: RefObject<HTMLInputElement | null>, value: string, onTyped: (text: string) => void): void {
  // A layout effect, so that the text is in the form before the first render that could erase it.
  useLayoutEffect(() => {
    const text = input.current?.value;
    if (text !== undefined && text !== value) onTyped(text);
  }, [input, value, onTyped]);
}
