import { batch, createSignal, isHydrating, isServer } from "#solid";
import * as solid from "solid-js";
import { getOwner, onCleanup, type Accessor } from "solid-js";
import { webSubmit, type SubmitTarget, type WebSubmit, type WebSubmitOptions } from "../../../bind/src/web.js";
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import type { FieldRows, RowsForm } from "../../../core/src/define/field-rows.js";
import type { FieldTimingSource, Timed } from "../../../core/src/define/field-timing.js";
import {
  mountForm,
  type FeaturesOption,
  type HeadlessForm,
  type LooseFeatures,
  type MountedForm,
  type MountFormOptions,
  type SubmitStatus,
} from "../../../core/src/define/headless.js";
import {
  mountFields,
  type FieldsetError,
  type MountFieldRowsOptions,
  type MountFieldsOptions,
  type MountTimedOptions,
} from "../../../core/src/define/with-output.js";
import type { FormError } from "../../../core/src/errors.js";
import type { NoFeatures } from "../../../core/src/features/plan.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";
import { keepFocus } from "../items.js";

// The least a Solid adapter needs on the 0.3 headless form. It lives with the
// tests and imports core's and bind's source by path, since neither exports its part yet.

/** What core lets an adapter read: a field handle, its `pending`, the form's status or the form itself. */
interface Source<S> {
  get(this: void): S;
  subscribe(this: void, listener: () => void): () => void;
}

/** Mirrors `source` in a signal until the current owner is disposed. Call it in a component or a root. */
export function createSource<S extends object | boolean>(source: Source<S>): Accessor<S> {
  // A write can come from a component body or a computation, so the signal allows owned writes.
  // Core's snapshots are plain objects or booleans, never functions, so the plain-value form of `createSignal` applies.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const [state, setState] = createSignal<S>(source.get() as Exclude<S, Function>, { ownedWrite: true });
  onCleanup(source.subscribe(() => setState(() => source.get())));
  return state;
}

/** An array's state with its rows. */
export interface RowsState<T, E> extends FieldState<T[], E>, Pick<RowList<T>, "rows"> {}

/**
 * Mirrors an array, given the handle and the rows of the same field. Both are
 * in one signal, so an effect in Solid 1 can't see moved rows with old errors.
 */
export function createRowsSource<T, E>(handle: StateHandle<T[], E>, rows: Pick<ArrayRows<T>, "get">): Accessor<RowsState<T, E>> {
  return createSource<RowsState<T, E>>({
    get: () => ({ ...handle.get(), rows: rows.get().rows }),
    subscribe: handle.subscribe,
  });
}

/**
 * The rows of `state`, for `<For each={rows()}>`. Without moveBefore, as on
 * Solid 1 or in an older browser, `For` blurs a focused element whose row it
 * moves. This focuses it again, as `Items` does.
 */
export function createRowList(state: Accessor<Pick<RowsState<unknown, unknown>, "rows">>): Accessor<RowList<unknown>["rows"]> {
  return () => {
    if (!isServer) keepFocus();
    return state().rows;
  };
}

/** What a text input needs of the value it edits. */
interface TextSource {
  /** The form's current text, not a signal's. Undefined once its row is gone. */
  readonly get: () => string | undefined;
  /** Saves what the user typed, as the input's own handler does. */
  readonly edit: (text: string) => void;
}

/**
 * A ref for a text input that may hold text from before hydration. Solid
 * doesn't write `value` while it hydrates, so the input would show text that
 * the form doesn't have. Once hydration is over, that text is saved as an edit
 * if the form still has what the server rendered. If the form has changed
 * since, the input shows the form's text. Create it in the component that
 * renders the input.
 */
export function createTextRef({ get, edit }: TextSource): (element: HTMLInputElement) => void {
  if (isServer || !isHydrating()) return () => {};
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  return (element) => {
    // `defaultValue` is the attribute, which typing doesn't change.
    const { value: typed, defaultValue: served, selectionStart, selectionEnd, selectionDirection } = element;
    // An edit now would change what the rest of the page hydrates with.
    queueMicrotask(() => {
      const current = get();
      if (disposed || current === undefined) return;
      const keep = typed !== served && current === served;
      const text = keep ? typed : current;
      if (element.value !== text) {
        element.value = text;
        // A write since then replaced the typed text. Email and number inputs have no selection.
        if (keep && selectionStart !== null) element.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
      }
      if (keep) edit(typed);
    });
  };
}

/** The headless form, with its status as an accessor. */
export interface SolidForm<V, Result, E = FormError> extends Omit<HeadlessForm<V, Result, E>, "status"> {
  readonly status: Accessor<SubmitStatus<Result>>;
}

/** A form from `mountFields` with `rows`. */
export interface SolidRowsForm<F extends Fieldset, Result> extends SolidForm<FieldsetInput<F>, Result, FieldsetError> {
  readonly rows: FieldRows<F>;
}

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

/** `Form` with the features' APIs. Without features it is `Form` itself. */
type WithFeatures<Form, Features extends object> = [keyof Features] extends [never] ? Form : Form & Features;

/** The form's `connection` feature, found by name. The overloads check that it is one. */
function connectionOf(form: object): Connectable | undefined {
  const { connection }: { readonly connection?: Connectable } = form;
  return connection;
}

/**
 * Runs `callback` after the first render, before the effects that are created
 * after this one, such as a child's. That is `onMount` in Solid 1. Solid 2 has
 * none, and its `onSettled` runs after every effect. Neither major runs the
 * callback on the server. Solid 2 takes a hydration id for the effect there
 * too, so call this in both places or in neither.
 */
function onMounted(callback: () => void) {
  interface Calls {
    readonly onMount?: (callback: () => void) => void;
    readonly createEffect: (compute: () => void, apply: () => void) => void;
  }
  const { onMount, createEffect }: Calls = solid;
  if (onMount) onMount(callback);
  else createEffect(() => {}, callback);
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

/**
 * Connects once the current owner has mounted, and disposes the form with that
 * owner. An owner that is disposed before that never connects. A `connect`
 * that throws reaches the nearest error boundary, as from any other effect. The
 * form is disposed first, because Solid 2 keeps the failed owner until the
 * boundary goes, and what had started would run until then.
 */
function connectWithOwner(form: object, dispose: () => void) {
  const connection = connectionOf(form);
  if (!connection) {
    onCleanup(dispose);
    return;
  }
  let disposed = false;
  let started = false;
  const release = () => {
    if (disposed) return;
    disposed = true;
    // First, so that the resources still run when the cancelled submission is published.
    // Core's connection has stopped after it. A substitute may have registered no cleanup.
    runAll([dispose, () => { if (started) connection.disconnect(); }]);
  };
  onCleanup(release);
  onMounted(() => {
    if (disposed) return;
    // Set first, because a `connect` that throws may have started something.
    started = true;
    try {
      connection.connect();
    } catch (error) {
      try {
        release();
      } catch {
        // The start's error is why there is nothing to show, so report that one.
      }
      throw error;
    }
  });
}

/**
 * `run` and `reset` with their commits batched. Core calls the listeners one
 * by one. Solid 1 would run effects between them, and one that reads two
 * fields would see half of the commit.
 */
function batchCommits<V>(form: Pick<HeadlessForm<V, unknown>, "run" | "reset">): Pick<HeadlessForm<V, unknown>, "run" | "reset"> {
  return {
    run: (fn) => batch(() => form.run(fn)),
    reset: (to) => batch(() => form.reset(to)),
  };
}

/** `features` for the core form that has these types. */
type AddFeatures<V, Result, E = FormError> = FeaturesOption<MountedForm<V, Result, E>, object>["features"];

/** Gives `features` a form that batches its commits, like the one the component gets. */
function batchFeatures<V, Result, E>(features: AddFeatures<V, Result, E>): AddFeatures<V, Result, E> {
  return features && ((plan, form, update) => features(plan, { ...form, ...batchCommits(form) }, update));
}

/** Ties the form to the current owner and keeps whatever else it has, such as `rows` and its features. */
function adapt<V, Result, E>({ form, dispose }: { readonly form: HeadlessForm<V, Result, E>; dispose(this: void): void }): SolidForm<V, Result, E> {
  connectWithOwner(form, dispose);
  return { ...form, ...batchCommits(form), status: createSource(form.status) };
}

/**
 * Mounts a form that is disposed with the current owner. The props are read
 * once, as the form is made. So are its `features`. One named `connection` is
 * connected once the owner has mounted, so on the server the setups run but no
 * resource starts.
 */
export function createHeadlessForm<V extends object, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFormOptions<V, Props, Result> & FeaturesOption<MountedForm<V, Result>, Features>,
  ...props: ResolveArgs<Props>
): WithFeatures<SolidForm<V, Awaited<Result>>, Features>;
export function createHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result> & FeaturesOption<MountedForm<V, Result>, object>,
  ...props: ResolveArgs<Props>
): SolidForm<V, Awaited<Result>> {
  return adapt(mountForm({ ...options, features: batchFeatures(options.features) }, ...props));
}

/**
 * `timing` with its commits batched. An edit can also change the errors of
 * fields that depend on it, and Solid 1 would run effects between the two.
 */
function batchTiming(timing: FieldTimingSource): FieldTimingSource {
  return (fields) => {
    const connection = timing(fields);
    return {
      ...connection,
      wrapState: (state) => connection.wrapState({ ...state, run: (fn) => batch(() => state.run(fn)) }),
    };
  };
}

/**
 * `createHeadlessForm` for `mountFields`. With `rows: fieldRows()` the form has
 * `rows`. With `timing: fieldTiming()` it has `validate`, and its handles `handleBlur`.
 * `features` get the form with its rows and timed handles.
 */
export function createFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> & MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, RowsForm<F, Result>>, Features>,
  ...props: ResolveArgs<Props>
): WithFeatures<Timed<F, { readonly form: SolidRowsForm<F, Awaited<Result>> }>["form"], Features>;
export function createFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>, Features>,
  ...props: ResolveArgs<Props>
): WithFeatures<Timed<F, { readonly form: SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> }>["form"], Features>;
export function createFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> & FeaturesOption<RowsForm<F, Result>, Features>,
  ...props: ResolveArgs<Props>
): WithFeatures<SolidRowsForm<F, Awaited<Result>>, Features>;
export function createFieldsForm<F extends Fieldset, Props, Result, Features extends AdapterFeatures = NoFeatures>(
  options: MountFieldsOptions<F, Props, Result> &
    FeaturesOption<MountedForm<FieldsetInput<F>, Result, FieldsetError>, Features>,
  ...props: ResolveArgs<Props>
): WithFeatures<SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError>, Features>;
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result> & { readonly features?: LooseFeatures | undefined },
  ...props: ResolveArgs<Props>
): SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> {
  const { timing } = options;
  // The overloads typed it for the form that `rows` and `timing` give.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const features = options.features as AddFeatures<FieldsetInput<F>, Result, FieldsetError>;
  return adapt(mountFields({ ...options, timing: timing && batchTiming(timing), features: batchFeatures(features) }, ...props));
}

/**
 * `webSubmit` for Solid, which never calls a ref with null. Whatever reads
 * `ref`, such as a spread, unlinks the button when it runs again or is disposed.
 * So a button that stays without its props submits with the fallback.
 */
export function createWebSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...options: WebSubmitOptions<Call>
): WebSubmit<Call> {
  const { formProps, submitProps } = webSubmit(form, ...options);
  return {
    formProps,
    submitProps: (...call) => ({
      type: "submit",
      // A new ref for each read. Solid 2 calls a ref again only if it is another
      // one, and Solid 1 also reads it in an effect that never calls it.
      get ref() {
        const { ref } = submitProps(...call);
        if (getOwner()) onCleanup(() => ref(null));
        return ref;
      },
    }),
  };
}
