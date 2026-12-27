import { misuse } from "../misuse.js";
import type {
  AnyDefinition,
  defineForm,
  Definition,
  DefinitionConfig,
  DefinitionTypes,
  ResolveArgs,
  ResolvedDefinition,
} from "./definition.js";
import type { FieldsDefine } from "./with-fields.js";

/**
 * Describes one custom config option. Extend it and declare the option under
 * its key. The form's types are on `this["~form"]`: `input`, `output`, `props`
 * and the awaited `result`. TypeScript has no `this` type inside a nested
 * object type, so pass it to a generic interface there.
 *
 * TypeScript infers the result from left to right, so in a config an option
 * whose callback reads `result` goes after `onSubmit`.
 */
export interface ConfigOption {
  /** Only a type. No option has it at runtime. */
  readonly "~form": DefinitionTypes<unknown, unknown, unknown, unknown>;
}

/** The keys `Options` adds to the config. */
type OptionKeys<Options extends ConfigOption> = Exclude<keyof Options, keyof ConfigOption>;

/** `Options` with `this["~form"]` set to one form's types. */
type ForForm<Options extends ConfigOption, Input, Output, Props, Result> = Options & {
  readonly "~form": DefinitionTypes<Input, Output, Props, Awaited<Result>>;
};

/**
 * The options whose type depends on the form's result. An option doesn't when
 * its type is identical for two results. Those are type parameters, so a
 * conditional type that reads the result counts too.
 *
 * Both sides are written out because TypeScript compares two uses of one alias
 * by their arguments, which makes different results look the same.
 */
/* oxlint-disable typescript/no-unnecessary-type-parameters -- The equality test needs distinct result slots at matching positions. */
type ResultKeys<Options extends ConfigOption> = {
  [Key in OptionKeys<Options>]: (<T>() => T extends (<I, O, P, A, _B>() => ForForm<Options, I, O, P, A>[Key]) ? 1 : 2) extends <
    T,
  >() => T extends (<I, O, P, _A, B>() => ForForm<Options, I, O, P, B>[Key]) ? 1 : 2
    ? never
    : Key;
}[OptionKeys<Options>];
/* oxlint-enable typescript/no-unnecessary-type-parameters */

/**
 * What the options in `Options` add to one form's config. `NoInfer` keeps
 * `defaultValues` and `onSubmit` the only places the form's types come from.
 *
 * An option gets the result only if it reads it. TypeScript settles every type
 * in `this["~form"]` when it types an option's callback, so otherwise any
 * callback before `onSubmit` would settle the result as undefined.
 */
export type OptionsFor<Options extends ConfigOption, Input, Output, Props, Result> = Pick<
  ForForm<Options, NoInfer<Input>, NoInfer<Output>, NoInfer<Props>, NoInfer<Result>>,
  ResultKeys<Options>
> &
  Pick<
    ForForm<Options, NoInfer<Input>, NoInfer<Output>, NoInfer<Props>, unknown>,
    Exclude<OptionKeys<Options>, ResultKeys<Options>>
  >;

/** A definition whose instances also carry their custom options. */
export interface ExtendedDefinition<Options extends ConfigOption, Input, Output, Props, Result>
  extends Definition<Input, Output, Props, Result> {
  readonly resolve: (
    ...args: ResolveArgs<Props>
  ) => ResolvedDefinition<Input, Output, Props, Result> & OptionsFor<Options, Input, Output, Props, Result>;
}

/** `define` with custom options. `Options` is the intersection of every option added so far. */
export interface ExtendedDefine<Options extends ConfigOption> {
  <Input, Props = undefined, Result = undefined>(
    config:
      | (DefinitionConfig<Input, Input, Props, Result> & OptionsFor<Options, Input, Input, Props, Result>)
      | ((
          props: Props,
        ) => DefinitionConfig<Input, Input, Props, Result> & OptionsFor<Options, Input, Input, Props, Result>),
  ): ExtendedDefinition<Options, Input, Input, Props, Result>;
  /** Only a type. It is never set at runtime. */
  readonly "~options"?: Options;
  /** The custom options' keys, in the order they were added. */
  readonly optionNames: readonly string[];
}

/** The type a value can't have, so the compiler prints `Message` where an option doesn't fit. */
export interface OptionError<Message extends string> {
  readonly optionError: Message;
}

type ReservedName = keyof ResolvedDefinition<unknown, unknown, unknown, unknown>;

/** The one key `Option` declares, or an error when it declares none, several or a taken one. */
type OptionName<Option extends ConfigOption, Name = OptionKeys<Option>> = [Name] extends [never]
  ? OptionError<"Declare the option's key.">
  : Name extends string
    ? [OptionKeys<Option>] extends [Name]
      ? // A record keyed by a wide string has no literal key.
        {} extends Record<Name, 1>
        ? OptionError<"An option's key must be a string literal.">
        : Name extends ReservedName
          ? OptionError<`Option "${Name}" is reserved.`>
          : Name
      : OptionError<"Declare one key per option.">
    : OptionError<"An option's key must be a string literal.">;

/** `unknown` when no earlier option has `Added`'s key. */
export type CheckFree<Added extends ConfigOption, Options extends ConfigOption> = [
  OptionKeys<Added> & OptionKeys<Options>,
] extends [never]
  ? unknown
  : OptionError<`Option "${OptionKeys<Added> & OptionKeys<Options> & string}" is already defined.`>;

/** The public `define`, or what a step made from it. */
export interface NamedDefine {
  (config: never): AnyDefinition;
  readonly "~options"?: ConfigOption;
  /** The custom options' keys, in the order they were added. */
  readonly optionNames: readonly string[];
}

/** `define`, or what an earlier step made from it. */
export type AnyDefine = (typeof defineForm | NamedDefine) & WithoutUI;

/** Refuses a define function from `withUI`, whose components the next step's types would lose. */
export interface WithoutUI {
  readonly "~baseUI"?: OptionError<"Add withUI after every other step.">;
}

/** Every custom option a define function has so far. */
export type OptionsOf<D extends AnyDefine> = D extends { readonly "~options"?: infer Options extends ConfigOption }
  ? Options
  : ConfigOption;

/** `D` with one more option. A define function that takes `fields` still takes them. */
type WithOption<D extends AnyDefine, Added extends ConfigOption> = "~others" extends keyof D
  ? FieldsDefine<NonNullable<D["~others"]> & Added>
  : ExtendedDefine<OptionsOf<D> & Added>;

/** A step that adds one option to `define`, or to a define function that already has some. */
export type OptionStep<Added extends ConfigOption> = <D extends AnyDefine>(
  define: D & CheckFree<Added, OptionsOf<D>>,
) => WithOption<D, Added>;

/** Throws when an earlier step added the option `name`. Returns the names that `define` has. */
export function refuseTaken(define: object, name: string): readonly string[] {
  // The base definition has none. Only the steps set it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { optionNames: names = [] } = define as { readonly optionNames?: readonly string[] };
  if (names.includes(name)) throw misuse(`Option "${name}" is already defined.`);
  return names;
}

const reserved: Readonly<Record<ReservedName, true>> = { defaultValues: true, onSubmit: true, props: true };

/**
 * Makes the step that adds a custom option to `define`. Each instance's
 * `resolve()` returns the option's value as the config gave it.
 *
 * ```ts
 * interface Summary extends ConfigOption {
 *   readonly summary?: (values: this["~form"]["input"]) => string;
 * }
 * const defineSummary = configOption<Summary>("summary")(define);
 * const form = defineSummary({ defaultValues: { name: "" }, summary: (values) => values.name });
 * ```
 */
export function configOption<Added extends ConfigOption = never>(name: OptionName<Added> & string): OptionStep<Added> {
  if (Object.keys(reserved).includes(name)) throw misuse(`Option "${name}" is reserved.`);
  const step = (define: AnyDefine): unknown => {
    const names = refuseTaken(define, name);
    // `define` copies every config key to each instance, so only the types change.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const base = define as typeof defineForm;
    const extended: typeof defineForm = (config) => base(config);
    return Object.assign(extended, { optionNames: [...names, name] });
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return step as OptionStep<Added>;
}
