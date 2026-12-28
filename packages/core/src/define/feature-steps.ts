import type { Connection } from "../features/connection.js";
import type { OriginJournal } from "../features/journal.js";
import { bind, bindRebase, type BindOptions } from "../features/bind.js";
import type { FeatureError } from "../features/feature.js";
import { type History, history } from "../features/history.js";
import { persist, type PersistOptions } from "../features/persist.js";
import { type Rebase, type RebaseRows, rebase } from "../features/rebase.js";
import type { RebaseConflict, RebaseDecision } from "../features/rebase-plan.js";
import type { DeepReadonly } from "../value.js";
import type { InputOf, PropsOf } from "./definition.js";
import { pipe } from "./pipe.js";
import { connected, journaled, type Plan } from "./plan-steps.js";
import { type CheckFeature, type FormFrom, type FeaturedDefinition, type InstallFeature, type MountableDefinition, type SetUpFeature, withFeature } from "./with-feature.js";

/**
 * Returns a definition whose forms also have the features that `steps` add.
 * Mount it with `useForm` or `createForm`, any number of times. Each form has
 * its own features, which stop with the component. The given definition stays
 * as it was, so it can also be mounted without them.
 *
 * ```ts
 * const note = withFeatures(
 *   define({ defaultValues: { title: "", text: "" }, onSubmit: save }),
 *   withStore({ get: store.getState, set: store.setState, subscribe: store.subscribe }),
 *   withHistory(),
 * );
 * // In a component:
 * const form = useForm(note);
 * form.history.undo();
 * ```
 *
 * It takes a definition of any define function, also one with fields, rows and
 * checks. A step can also be called with the definition itself:
 * `withHistory()(definition)`. A bundle has only the features whose steps it uses.
 * It is `pipe` by another name, so it takes at most ten steps.
 */
export const withFeatures = pipe;

/** An option of a step, or a function that makes it from the props of each new form. */
export type PerForm<Option, Props> = Option | ((props: Props) => Option);

/** `unknown` when the props of `D` are what a step's function takes. */
type CheckProps<D extends MountableDefinition, Props> = [PropsOf<D>] extends [Props]
  ? unknown
  : FeatureError<"The function takes other props than the form.">;

/** `unknown` when a store of `V` can hold the form's values, and the form can hold the store's. */
type CheckStore<D extends MountableDefinition, V> = BindOptions<V> extends BindOptions<InputOf<D>>
  ? unknown
  : FeatureError<"The store's values must have the type of the form's.">;

/** The step that `withStore` returns. */
export type StoreStep<V, Props> = <D extends MountableDefinition>(
  definition: D & CheckStore<D, V> & CheckProps<D, Props> & CheckFeature<"bind", D>,
) => FeaturedDefinition<D, { readonly bind: undefined }>;

/**
 * `unknown` when the forms of `D` have rows exactly when the step got `rebaseRows`. A form with
 * rows would lose their merging without it, and one without rows would bundle it for nothing.
 */
export type CheckRows<D extends MountableDefinition, Rows extends boolean> = "rows" extends keyof FormFrom<D>
  ? Rows extends true ? unknown : FeatureError<"This form has rows. Give `rebaseRows` to the step.">
  : Rows extends false ? unknown : FeatureError<"This form has no rows. Leave out `rebaseRows`.">;

/** The step that `withStoreRebase` returns. `Rows` says whether it got `rebaseRows`. */
export type StoreRebaseStep<V, Props, Rows extends boolean = false> = <D extends MountableDefinition>(
  definition: D & CheckStore<D, V> & CheckProps<D, Props> & CheckFeature<"bind", D> & CheckFeature<"rebase", D> & CheckRows<D, Rows>,
) => FeaturedDefinition<D, { readonly bind: undefined; readonly rebase: Rebase<DeepReadonly<InputOf<D>>> }>;

/** The step that `withHistory` returns. */
export type HistoryStep = <D extends MountableDefinition>(
  definition: D & CheckFeature<"history", D>,
) => FeaturedDefinition<D, { readonly history: History }>;

/** The step that `withPersist` returns. */
export type PersistStep<Props> = <D extends MountableDefinition>(
  definition: D & CheckProps<D, Props> & CheckFeature<"persist", D>,
) => FeaturedDefinition<D, { readonly persist: void }>;

/** The option for one new form. No option is a function itself. */
const optionFor = <Option extends object | string>(option: PerForm<Option, never>, props: unknown): Option =>
  // `CheckProps` checked the props.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  typeof option === "function" ? option(props as never) : option;

/** Makes the setup of a store's step. `install` gets the form's own store. */
const boundTo =
  <V extends object>(
    store: PerForm<BindOptions<V>, never>,
    install: (options: BindOptions<Record<string, unknown>>, ...args: Parameters<InstallFeature>) => ReturnType<InstallFeature>,
  ): SetUpFeature =>
  (props) => {
    // The features only know that a form's values are some object. `CheckStore` checked them.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const options = optionFor(store, props) as unknown as BindOptions<Record<string, unknown>>;
    return { values: options.initial === "form" ? undefined : options.get(), install: (...args) => install(options, ...args) };
  };

const rebased = (rows: RebaseRows | undefined, ...[plan, form, update]: Parameters<InstallFeature>) => rebase(form, update, rows)(plan);

/**
 * Keeps the values of each form in step with a store your app owns. `get`
 * returns the store's value, `set` takes the form's and `subscribe` tells of
 * changes. The value must have the form's type:
 *
 * ```ts
 * const store = createStore(() => ({ profile: { name: "", email: "" } }));
 * const profile = withFeatures(
 *   define({ defaultValues: { name: "", email: "" } }),
 *   withStore({
 *     get: () => store.getState().profile,
 *     set: (values) => store.setState({ profile: values }),
 *     subscribe: store.subscribe,
 *   }),
 * );
 * ```
 *
 * Give a function to pick a store from the form's props, so that each form can
 * have its own: `withStore(({ store }: { store: ProfileStore }) => ({ get: ... }))`.
 *
 * - **Start.** The form starts with the store's value, on a server too, and isn't
 *   dirty. A `reset` to `"initial"` goes back to it. With `initial: "form"` the
 *   store gets the form's defaults once the component is mounted.
 * - **Out.** Each commit that changes values calls `set` once, with what
 *   changed as its second argument. The store's own call for it is ignored.
 * - **In.** A change of the store replaces the values in one commit, which isn't
 *   a user edit and isn't sent back. The form listens while its component is
 *   mounted, and catches up when React shows a hidden one again.
 *
 * `get` must return the same object until the value changes. The form shares
 * it, so replace the value and never change it. The step works after any others.
 */
export function withStore<V extends object, Props = unknown>(store: PerForm<BindOptions<V>, Props>): StoreStep<V, Props> {
  // First, so that what records or saves starts from the store's values.
  return (definition) => withFeature(definition, boundTo(store, (options, plan, form) => bind(form, options)(connected(plan))), true);
}

/** Decides each place where the form and a change of the store differ. */
type ResolveRebase = (conflict: RebaseConflict) => RebaseDecision;

/** The second argument of `withStoreRebase`. */
export interface StoreRebaseOptions {
  /** Decides each place where the form has another value. By default dirty ones stay and the rest is taken. */
  readonly resolve?: ResolveRebase | undefined;
  /** `rebaseRows`. A form with `withRows` needs it, and any other form refuses it. */
  readonly rows?: RebaseRows | undefined;
}

/**
 * `withStore` that keeps unsaved edits. A change of the store becomes the
 * form's baseline, and `resolve` decides each place where the form has another
 * value. By default dirty ones stay and the rest is taken. What stays goes to
 * the store with the next edit. The form also has `rebase`, as from `withRebase`.
 *
 * ```ts
 * withStoreRebase(store);
 * withStoreRebase(store, resolve);
 * // For a form with `withRows`. `resolve` is optional.
 * withStoreRebase(store, { rows: rebaseRows, resolve });
 * ```
 */
export function withStoreRebase<V extends object, Props = unknown>(
  store: PerForm<BindOptions<V>, Props>,
  options: StoreRebaseOptions & { readonly rows: RebaseRows },
): StoreRebaseStep<V, Props, true>;
export function withStoreRebase<V extends object, Props = unknown>(
  store: PerForm<BindOptions<V>, Props>,
  options?: ResolveRebase | (StoreRebaseOptions & { readonly rows?: undefined }),
): StoreRebaseStep<V, Props>;
export function withStoreRebase<V extends object, Props = unknown>(
  store: PerForm<BindOptions<V>, Props>,
  given?: ResolveRebase | StoreRebaseOptions,
): StoreRebaseStep<V, Props, boolean> {
  const { resolve, rows }: StoreRebaseOptions = typeof given === "function" ? { resolve: given } : given ?? {};
  const setUp = boundTo(store, (options, plan, form, update) => {
    // Its `rebase` takes any object that has the form's keys.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const ready = connected(rebased(rows, plan, form, update)) as Plan<{ journal: OriginJournal; connection: Connection; rebase: Rebase<Record<string, unknown>> }>;
    return bindRebase(form, options, resolve)(ready);
  });
  return (definition) => withFeature(definition, setUp, true);
}

/**
 * Gives each form `history`, with `undo`, `redo`, `clear` and a `status` to
 * subscribe to. A step is one commit, and it keeps the latest `limit`, 100 by
 * default. A reset forgets them. With `withRows`, undoing puts back the rows too.
 *
 * ```ts
 * const note = withFeatures(define({ defaultValues: { text: "" } }), withHistory());
 * // In a component:
 * const form = useForm(note);
 * form.history.undo();
 * ```
 */
export function withHistory(limit?: number): HistoryStep {
  return (definition) => withFeature(definition, () => ({ install: (plan, form) => history(form, limit)(journaled(plan)) }));
}

/**
 * Saves each form's values as JSON under a key once the page is idle after an
 * edit, and writes saved ones back when its component mounts. Storage is
 * `localStorage` unless you give another: `withPersist({ key: "draft", storage: sessionStorage })`.
 *
 * Forms that are mounted together need a key each. Take it from the props:
 *
 * ```ts
 * withPersist(({ id }: { id: string }) => `note:${id}`)
 * ```
 *
 * A server and the render that hydrates show the defaults. An unmount saves at
 * once what is still waiting. Nothing breaks when storage is blocked or full.
 * Next to `withStore`, a saved draft replaces the store's value.
 */
export function withPersist<Props = unknown>(options: PerForm<string | PersistOptions, Props>): PersistStep<Props> {
  return (definition) =>
    withFeature(definition, (props) => {
      const chosen = optionFor(options, props);
      return { install: (plan, form, _update, fields) => persist(form, chosen, fields)(connected(plan)) };
    });
}

/**
 * Gives each form `rebase(incoming, resolve)`, which makes a newer copy of the
 * values the baseline without losing edits. `resolve` returns `"keep"`,
 * `"take"` or `{ value }` for each place where the form has another value:
 *
 * ```ts
 * form.rebase(fresh, ({ dirty }) => (dirty ? "keep" : "take"));
 * ```
 *
 * Objects are compared key by key, and an array is one place. A form with
 * `withRows` takes `withRebase(rebaseRows)`, and the type and the mount refuse
 * it without. Then the rows of an `each` field are compared too, also of one
 * directly in a row. Conflict paths have row IDs.
 * With `keyOf`, a row that one side added or removed is a conflict of its own,
 * whose value is undefined on the sides that don't have it.
 *
 * An array is one conflict when merging it would be a guess: a row moved, a key
 * is missing or changed, or both sides added rows in the same place. Keeping
 * it leaves out rows that the server added.
 *
 * Everything changes in one commit, and nothing does when `resolve` throws.
 * When the baseline changes, `history` forgets its steps.
 */
export function withRebase(): RebaseStep<false>;
export function withRebase(rows: RebaseRows): RebaseStep<true>;
export function withRebase(rows?: RebaseRows): RebaseStep<boolean> {
  return (definition) => withFeature(definition, () => ({ install: (...args) => rebased(rows, ...args) }));
}

/** The step that `withRebase` returns. `Rows` says whether it got `rebaseRows`. */
export type RebaseStep<Rows extends boolean> = <D extends MountableDefinition>(
  definition: D & CheckFeature<"rebase", D> & CheckRows<D, Rows>,
) => FeaturedDefinition<D, { readonly rebase: Rebase<DeepReadonly<InputOf<D>>> }>;
