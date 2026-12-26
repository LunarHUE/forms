import type { PlatformAbortSignal } from "../value.js";

/**
 * The arguments `resolve` takes. Props can be left out exactly when the config
 * callback accepts undefined. A form without props takes none.
 */
export type ResolveArgs<Props> = unknown extends Props
  ? [props?: Props]
  : [Props] extends [undefined]
    ? []
    : undefined extends Props
      ? [props?: Props]
      : [props: Props];

/** What `onSubmit` gets besides the submitted values. */
export interface SubmitContext<Input, Props> {
  /** The form's values as they were before any transformation. */
  readonly input: Input;
  /** The props this instance was resolved with, or undefined when it got none. */
  readonly props: Props;
  /**
   * This attempt's own signal, from the form's engine. With
   * `createSubmissionEngine` it aborts when a reset or disposing the form
   * cancels the attempt, and never once `onSubmit`'s result has settled it.
   *
   * Cancelling doesn't stop `onSubmit`. Pass the signal to what can stop, such
   * as `fetch`, and call `signal.throwIfAborted()` before each further step:
   *
   * ```ts
   * onSubmit: async (values, { signal }) => {
   *   const url = await upload(values.photo, { signal });
   *   signal.throwIfAborted();
   *   await fetch("/profile", { method: "POST", body: JSON.stringify({ url }), signal });
   * }
   * ```
   *
   * The submission settles as `cancelled` whether or not `onSubmit` reads the
   * signal, and what it returns or throws after that is ignored. A server may
   * still have handled a request that was aborted.
   */
  readonly signal: PlatformAbortSignal;
}

/** What a form is made from. A step can give `onSubmit` a larger `Context`. */
export interface DefinitionConfig<Input, Output, Props, Result, Context = SubmitContext<Input, Props>> {
  /** The starting values. The form's input type is inferred from them. */
  readonly defaultValues: Input;
  /** Handles a submit. The form's result type is what this returns, awaited. */
  readonly onSubmit?: (values: Output, ctx: Context) => Result;
}

/** One instance's config, with the props it came from. */
export interface ResolvedDefinition<Input, Output, Props, Result, Context = SubmitContext<Input, Props>>
  extends DefinitionConfig<Input, Output, Props, Result, Context> {
  readonly props: Props;
}

/** The types a definition carries for `InputOf` and the other helpers. */
export interface DefinitionTypes<Input, Output, Props, Result> {
  readonly input: Input;
  readonly output: Output;
  readonly props: Props;
  readonly result: Result;
}

/** One instance as an adapter mounts it. The adapter's own types describe `form`. */
export interface DefinitionInstance {
  readonly form: object;
  /** Takes submissions again after `disconnect`. A new instance already does. */
  connect(this: void): void;
  /** Cancels the pending submission and refuses others until `connect`. The form keeps its state. */
  disconnect(this: void): void;
  /** Cancels the pending submission and refuses others for good. */
  dispose(this: void): void;
}

/** A form's definition. One definition makes any number of instances. */
export interface Definition<Input, Output, Props, Result> {
  /** Only a type. It is never set at runtime. */
  readonly "~types"?: DefinitionTypes<Input, Output, Props, Awaited<Result>>;
  /**
   * Returns the config for one new instance. A config callback runs on every
   * call, so defaults it creates belong to that instance alone. Nothing is
   * cloned: defaults from a static config, or that a callback takes from
   * outside itself, are the same reference in every instance.
   */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedDefinition<Input, Output, Props, Result>;
  /** Internal: makes an instance for `useForm` or `createForm`, given what `resolve` takes. `withEngine` sets it. Until then it throws. */
  readonly "~mount"?: (...props: readonly unknown[]) => DefinitionInstance;
}

/** Any definition, whatever its types. */
export interface AnyDefinition {
  readonly "~types"?: DefinitionTypes<unknown, unknown, unknown, unknown>;
  readonly resolve: (...args: never) => unknown;
}

type TypesOf<D extends AnyDefinition> = NonNullable<D["~types"]>;

/** The values a form holds while it is edited. */
export type InputOf<D extends AnyDefinition> = TypesOf<D>["input"];

/** The values `onSubmit` gets. The same as the input until a definition can transform it. */
export type OutputOf<D extends AnyDefinition> = TypesOf<D>["output"];

/** The props an instance takes. Includes undefined when they can be left out. */
export type PropsOf<D extends AnyDefinition> = TypesOf<D>["props"];

/** What `onSubmit` returns, awaited. Undefined without an `onSubmit`. */
export type ResultOf<D extends AnyDefinition> = TypesOf<D>["result"];

/** What a define function does with a plain config. */
export type DefineCall = <Input, Props = undefined, Result = undefined>(
  config:
    | DefinitionConfig<Input, Input, Props, Result>
    | ((props: Props) => DefinitionConfig<Input, Input, Props, Result>),
) => Definition<Input, Input, Props, Result>;

/** The type of `define` and `defineForm`. It has a name so that a consumer's declarations can refer to it. */
export interface Define extends DefineCall {
  /** Empty, because no step has added an option. `pipe` tells a define function from a validator by it. */
  readonly optionNames: readonly string[];
}

const makeDefinition = <Input, Props = undefined, Result = undefined>(
  config:
    | DefinitionConfig<Input, Input, Props, Result>
    | ((props: Props) => DefinitionConfig<Input, Input, Props, Result>),
): Definition<Input, Input, Props, Result> => ({
  resolve: (...args) => {
    // `ResolveArgs` allows no argument only when `Props` includes undefined.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const props = args[0] as Props;
    return { ...(typeof config === "function" ? config(props) : config), props };
  },
  "~mount": () => {
    throw new Error("Add an engine with withEngine.");
  },
});

/**
 * Defines a form from a config, or from a callback that makes one from an
 * instance's props. Annotate the callback's parameter to type the props, and
 * give it a default or mark it optional to let instances leave them out. A
 * static config takes props only when its `onSubmit` annotates them on `ctx`.
 *
 * It has no submission engine, so `useForm` and `createForm` throw for its
 * definitions. Add one with `withEngine`, or use `define`, which has the
 * default engine:
 *
 * ```ts
 * const defineSaved = pipe(defineForm, withEngine(myEngine), withFields);
 * ```
 */
export const defineForm: Define = /* @__PURE__ */ Object.assign(makeDefinition, { optionNames: [] });
