import { addFeature, type BuiltInName, type FeaturePlan, type OnCleanup } from "./plan.js";

/** What a feature's setup gets. `Needed` has the API it needs from each feature in `requires`. */
// The empty default says a feature needs no others.
// oxlint-disable-next-line typescript/no-empty-object-type
export interface FeatureContext<Needed extends object = {}> {
  /** The form instance, typed with only what this feature requires. */
  readonly form: Readonly<Needed>;
  /**
   * Registers a function to run once when the form is disposed, or when this
   * setup or a later one throws. The last one registered runs first, so the
   * features this one requires are still in place. Register each resource as
   * soon as it is acquired. Throws once disposal has started, and on a form
   * that nothing disposes.
   */
  readonly onCleanup: OnCleanup;
}

/** The type a value can't have, so the compiler prints `Message` where a feature doesn't fit. */
export interface FeatureError<Message extends string> {
  readonly featureError: Message;
}

/** `unknown` when `Name` is one literal the form can take. A wide `string` would type every key of the form. */
export type CheckName<Name extends string, All = Name> = Name extends unknown
  ? [All] extends [Name] ? LiteralName<Name> : FeatureError<"A feature needs a single name.">
  : never;

type LiteralName<Name extends string> =
  // A record keyed by a wide string or a template has no required keys.
  {} extends Record<Name, 1>
    ? FeatureError<"A feature's name must be a string literal.">
    : Name extends BuiltInName
      ? FeatureError<`Feature name "${Name}" is reserved.`>
      : unknown;

/** `unknown` when `requires` lists every key the context asks for. */
type CheckRequires<Needed extends object, Names extends string> = [Exclude<keyof Needed, Names>] extends [never]
  ? unknown
  : FeatureError<`List "${Exclude<keyof Needed, Names> & string}" in requires.`>;

/** `unknown` when neither the form nor an earlier feature uses `Name`. */
export type CheckFree<Name extends string, Form, Features> = Name extends keyof Form
  ? FeatureError<`Feature name "${Name}" is reserved.`>
  : Name extends keyof Features
    ? FeatureError<`Feature "${Name}" is already in this form.`>
    : unknown;

/**
 * A step that adds one feature to a plan. It takes only the plan, so any
 * `pipe(base, ...steps)` can run it. The plan's features must include
 * `Needed`, compared by type, so any feature with a fitting API under that
 * name will do.
 */
export type FeatureStep<Name extends string, Needed extends object, Api> = <
  Form extends object,
  Features extends { readonly [K in keyof Needed]-?: Needed[K] },
>(
  plan: FeaturePlan<Form, Features> & CheckFree<Name, Form, Features>,
) => FeaturePlan<Form, Features & { readonly [K in Name]: Api }>;

/** What `feature` takes. */
export interface FeatureOptions<
  Name extends string,
  Names extends string,
  Needed extends object,
  Args extends readonly unknown[],
  Api,
> {
  /** Where the API goes on the form. */
  readonly name: Name;
  /** The features that must come before this one, by name. */
  readonly requires?: readonly Names[];
  /** Runs once for each form instance. What it returns is `form[name]`. */
  readonly setup: (context: FeatureContext<Needed>, ...args: Args) => Api;
}

/**
 * Declares a feature and returns its factory. The factory takes the arguments
 * `setup` has after the context and returns the step that adds the feature.
 *
 * ```ts
 * const shortcuts = feature({
 *   name: "shortcuts",
 *   requires: ["history"],
 *   setup({ form }: FeatureContext<{ history: Undoable }>, key: string) {
 *     return { press: (pressed: string) => pressed === key && form.history.undo() };
 *   },
 * });
 * const plan = pipe(base, history(), shortcuts("z"));
 * ```
 */
export function feature<
  const Name extends string,
  // The empty default is the context of a feature that requires nothing.
  // oxlint-disable-next-line typescript/no-empty-object-type
  Needed extends object = {},
  const Names extends keyof Needed & string = never,
  Args extends readonly unknown[] = [],
  Api = unknown,
>(
  options: FeatureOptions<Name, Names, Needed, Args, Api> & CheckName<Name> & CheckRequires<Needed, Names>,
): (...args: Args) => FeatureStep<Name, Needed, Api> {
  const { name, requires = [], setup }: FeatureOptions<Name, Names, Needed, Args, Api> = options;
  return (...args) =>
    (plan) =>
      addFeature(plan, {
        name,
        requires,
        // The step's type checked that the plan has `Needed`, and the plan installs in order.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        setup: (form, onCleanup) => setup({ form: form as Readonly<Needed>, onCleanup }, ...args),
      });
}
