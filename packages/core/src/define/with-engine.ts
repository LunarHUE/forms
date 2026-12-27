import type { SubmissionEngine } from "../submission/engine.js";
import type { Define } from "./define.js";
import { defineForm, type DefinitionInstance, type ResolvedDefinition } from "./definition.js";
import { type MountHeadlessOptions, mountHeadless } from "./headless.js";

/** What `withValidation` puts in a resolved config. */
export interface ValidationHooks<V extends object> {
  readonly "~validation": Required<Pick<MountHeadlessOptions<V, V, unknown, unknown, object>, "check" | "wrapState">> &
    Partial<Pick<MountHeadlessOptions<V, V, unknown, unknown, object>, "finish">>;
}

type InstanceOptions<V extends object> = MountHeadlessOptions<V, V, undefined, unknown, object>;

/** What `withFeature` gives `~mount` after the props. It returns `options` with what the form needs for features. */
export type PrepareMount = <V extends object>(options: InstanceOptions<V>) => InstanceOptions<V>;

/** A definition whose `~mount` takes a `PrepareMount` after the props. Every define function made from `withEngine` makes them. */
interface PreparedDefinition {
  readonly "~mount"?: (...props: readonly unknown[]) => DefinitionInstance;
  /** What `withFeature` keeps. Later features start again from its `mount`, not from `~mount`. */
  readonly "~features"?: object;
}

type Mount = NonNullable<PreparedDefinition["~mount"]>;

/** `mount` whose options go through `change` before any `prepare` of its caller. */
const prepared =
  (mount: Mount, change: PrepareMount): Mount =>
  (props, prepare) =>
    // Only the steps of this folder pass a second argument.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    mount(props, ((options) => (prepare ? (prepare as PrepareMount)(change(options)) : change(options))) satisfies PrepareMount);

/**
 * Returns `definition` with instances made from the options that `change` returns, also once
 * features are added. Throws for a definition that can't be mounted, which only an internal one is.
 */
export function prepareMount<D extends PreparedDefinition>(definition: D, change: PrepareMount): D & { readonly "~mount": Mount } {
  const { "~mount": mount, "~features": features } = definition;
  if (!mount) throw new Error("Only a definition made with `define` or `withEngine` can have features.");
  return {
    ...definition,
    "~mount": prepared(mount, change),
    ...(features && "mount" in features && {
      // `withFeature` puts a mount there.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      "~features": { ...features, mount: prepared(features.mount as Mount, change) },
    }),
  };
}

/** Mounts a resolved config with `engine`, which `disconnect` turns off and `connect` turns on again. */
function mountInstance<V extends object>(
  resolved: ResolvedDefinition<V, V, undefined, unknown> & Partial<ValidationHooks<V>> & { readonly fields?: object },
  engine: SubmissionEngine,
  prepare: PrepareMount,
): DefinitionInstance {
  let connected = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    // A wrapper, because an engine's `cancel` may need its `this`.
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  // Without `connect`, whose code only features and submission steps use. They add it in `prepare`.
  const mounted = mountHeadless(prepare({ definition: { resolve: () => resolved }, engine: gated, finish: (form) => form, ...resolved["~validation"] }));
  return {
    ...mounted,
    "~fields": resolved.fields,
    connect() {
      connected = true;
    },
    disconnect() {
      // Set first, because cancelling notifies listeners and one of them may submit.
      connected = false;
      cancel?.();
    },
  };
}

/**
 * Makes a define function whose forms submit through `engine`. It works as
 * `define` does, on its own or as the start of a `pipe`:
 *
 * ```ts
 * const defineSaved = pipe(withEngine(myEngine), withFields);
 * const contact = defineSaved({ fields: { name: field("") }, onSubmit: save });
 * ```
 *
 * The engine decides what `submit` does while a submission is pending. It is
 * called once for each form, with that form's hooks. A bundle has only the
 * engine given here, not the one `define` uses.
 */
export const withEngine = (engine: SubmissionEngine): Define => {
  const mountable: typeof defineForm = (config) => {
    const definition = defineForm(config);
    return {
      ...definition,
      // The adapters' types check the values and the props.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      "~mount": (props, prepare = (options: unknown) => options) => mountInstance(definition.resolve(...([props] as never)) as never, engine, prepare as PrepareMount),
    };
  };
  return Object.assign(mountable, { optionNames: [] });
};
