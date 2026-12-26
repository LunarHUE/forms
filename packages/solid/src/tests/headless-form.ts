import { batch, createSignal } from "#solid";
import { getOwner, onCleanup, type Accessor } from "solid-js";
import { webSubmit, type SubmitTarget, type WebSubmit, type WebSubmitOptions } from "../../../bind/src/web.js";
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import type { FieldRows } from "../../../core/src/define/field-rows.js";
import type { FieldTimingSource, Timed } from "../../../core/src/define/field-timing.js";
import { mountForm, type HeadlessForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";
import {
  mountFields,
  type FieldsetError,
  type MountFieldRowsOptions,
  type MountFieldsOptions,
  type MountTimedOptions,
} from "../../../core/src/define/with-output.js";
import type { FormError } from "../../../core/src/errors.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset, FieldsetInput } from "../../../core/src/fields/fieldset.js";
import type { RowList } from "../../../core/src/fields/rows.js";
import type { FieldState, StateHandle } from "../../../core/src/internal/field-handle.js";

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

/** The headless form, with its status as an accessor. */
export interface SolidForm<V, Result, E = FormError> extends Omit<HeadlessForm<V, Result, E>, "status"> {
  readonly status: Accessor<SubmitStatus<Result>>;
}

/** A form from `mountFields` with `rows`. */
export interface SolidRowsForm<F extends Fieldset, Result> extends SolidForm<FieldsetInput<F>, Result, FieldsetError> {
  readonly rows: FieldRows<F>;
}

/** Disposes the form with the current owner and keeps whatever else it has, such as `rows`. */
function adapt<V, Result, E>({ form, dispose }: { readonly form: HeadlessForm<V, Result, E>; dispose(this: void): void }): SolidForm<V, Result, E> {
  onCleanup(dispose);
  return {
    ...form,
    status: createSource(form.status),
    // Core calls the listeners one by one. Solid 1 would run effects between
    // them, and one that reads two fields would see half of the commit.
    run: (fn) => batch(() => form.run(fn)),
    reset: (to) => batch(() => form.reset(to)),
  };
}

/** Mounts a form that is disposed with the current owner. The props are read once, as the form is made. */
export function createHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): SolidForm<V, Awaited<Result>> {
  return adapt(mountForm(options, ...props));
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
 */
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldRowsOptions<F, Props, Result> & MountTimedOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): Timed<F, { readonly form: SolidRowsForm<F, Awaited<Result>> }>["form"];
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountTimedOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): Timed<F, { readonly form: SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> }>["form"];
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldRowsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): SolidRowsForm<F, Awaited<Result>>;
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError>;
export function createFieldsForm<F extends Fieldset, Props, Result>(
  options: MountFieldsOptions<F, Props, Result>,
  ...props: ResolveArgs<Props>
): SolidForm<FieldsetInput<F>, Awaited<Result>, FieldsetError> {
  const { timing } = options;
  return adapt(mountFields({ ...options, timing: timing && batchTiming(timing) }, ...props));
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
