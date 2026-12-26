import { batch, createSignal } from "#solid";
import { onCleanup, type Accessor } from "solid-js";
import type { ResolveArgs } from "../../../core/src/define/definition.js";
import { mountForm, type HeadlessForm, type MountFormOptions, type SubmitStatus } from "../../../core/src/define/headless.js";

// The least a Solid adapter needs on the 0.3 headless form. It lives with the
// tests and imports core's source by path, since core doesn't export that form yet.

/** What core lets an adapter read: a field handle, the form's status or the form itself. */
interface Source<S> {
  get(this: void): S;
  subscribe(this: void, listener: () => void): () => void;
}

/** Mirrors `source` in a signal until the current owner is disposed. Call it in a component or a root. */
export function createSource<S extends object>(source: Source<S>): Accessor<S> {
  // A write can come from a component body or a computation, so the signal allows owned writes.
  // Core's snapshots are plain objects, never functions, so the plain-value form of `createSignal` applies.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const [state, setState] = createSignal<S>(source.get() as Exclude<S, Function>, { ownedWrite: true });
  onCleanup(source.subscribe(() => setState(() => source.get())));
  return state;
}

/** The headless form, with its status as an accessor. */
export interface SolidForm<V, Result> extends Omit<HeadlessForm<V, Result>, "status"> {
  readonly status: Accessor<SubmitStatus<Result>>;
}

/** Mounts a form that is disposed with the current owner. The props are read once, as the form is made. */
export function createHeadlessForm<V extends object, Props, Result>(
  options: MountFormOptions<V, Props, Result>,
  ...props: ResolveArgs<Props>
): SolidForm<V, Awaited<Result>> {
  const { form, dispose } = mountForm(options, ...props);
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
