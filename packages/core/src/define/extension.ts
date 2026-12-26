import type {
  defineForm,
  Definition,
  DefinitionConfig,
  DefinitionTypes,
  ResolveArgs,
  ResolvedDefinition,
} from "./definition.js";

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
 * What the options in `Options` add to one form's config. `NoInfer` keeps
 * `defaultValues` and `onSubmit` the only places the form's types come from.
 */
type OptionsFor<Options extends ConfigOption, Input, Output, Props, Result> = Pick<
  ForForm<Options, NoInfer<Input>, NoInfer<Output>, NoInfer<Props>, NoInfer<Result>>,
  OptionKeys<Options>
>;

/** A definition whose instances also carry their custom options. */
export interface ExtendedDefinition<Options extends ConfigOption, Input, Output, Props, Result>
  extends Definition<Input, Output, Props, Result> {
  readonly resolve: (
    ...args: ResolveArgs<Props>
  ) => ResolvedDefinition<Input, Output, Props, Result> & OptionsFor<Options, Input, Output, Props, Result>;
}

/** `defineForm` with custom options. `Options` is the intersection of every option added so far. */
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
type CheckFree<Added extends ConfigOption, Options extends ConfigOption> = [
  OptionKeys<Added> & OptionKeys<Options>,
] extends [never]
  ? unknown
  : OptionError<`Option "${OptionKeys<Added> & OptionKeys<Options> & string}" is already defined.`>;

/** A step that adds one option to `defineForm`, or to a define function that already has some. */
export type OptionStep<Added extends ConfigOption> = <Options extends ConfigOption = ConfigOption>(
  define: (typeof defineForm | ExtendedDefine<Options>) & CheckFree<Added, Options>,
) => ExtendedDefine<Options & Added>;

const reserved: Readonly<Record<ReservedName, true>> = { defaultValues: true, onSubmit: true, props: true };

/**
 * Makes the step that adds a custom option to `defineForm`. Each instance's
 * `resolve()` returns the option's value as the config gave it.
 *
 * ```ts
 * interface Summary extends ConfigOption {
 *   readonly summary?: (values: this["~form"]["input"]) => string;
 * }
 * const define = pipe(defineForm, configOption<Summary>("summary"));
 * const form = define({ defaultValues: { name: "" }, summary: (values) => values.name });
 * ```
 */
export function configOption<Added extends ConfigOption = never>(name: OptionName<Added> & string): OptionStep<Added> {
  if (Object.keys(reserved).includes(name)) throw new Error(`Option "${name}" is reserved.`);
  return <Options extends ConfigOption>(define: typeof defineForm | ExtendedDefine<Options>) => {
    const names = "optionNames" in define ? define.optionNames : [];
    if (names.includes(name)) throw new Error(`Option "${name}" is already defined.`);
    // `defineForm` copies every config key to each instance, so only the types change.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const base = define as typeof defineForm;
    const extended: typeof defineForm = (config) => base(config);
    const result: unknown = Object.assign(extended, { optionNames: [...names, name] });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return result as ExtendedDefine<Options & Added>;
  };
}
