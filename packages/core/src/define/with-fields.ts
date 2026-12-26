import { fieldsetDefaults, type DefaultsArgs, type Fieldset, type FieldsetInput } from "../fields/fieldset.js";
import type { DefinitionConfig, defineForm, SubmitContext } from "./definition.js";
import {
  configOption,
  type AnyDefine,
  type CheckFree,
  type ConfigOption,
  type ExtendedDefinition,
  type OptionsFor,
  type OptionsOf,
} from "./extension.js";

/** The `fields` option. Each instance's `resolve()` returns the declarations as they were given. */
export interface FieldsOption<F extends Fieldset = Fieldset> extends ConfigOption {
  readonly fields: F;
}

/** The overrides for the fields' own defaults. They can be left out when every field has one. */
type FieldsDefaults<F extends Fieldset> = [] extends DefaultsArgs<F>
  ? { readonly defaultValues?: DefaultsArgs<F>[0] }
  : { readonly defaultValues: DefaultsArgs<F>[0] };

/** A config whose input type comes from `fields`, not from `defaultValues`. */
export type FieldsConfig<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Output = FieldsetInput<F>,
  Context = SubmitContext<FieldsetInput<F>, Props>,
> = {
  readonly fields: F;
} & Pick<DefinitionConfig<FieldsetInput<F>, Output, Props, Result, Context>, "onSubmit"> &
  FieldsDefaults<NoInfer<F>> &
  OptionsFor<Options, FieldsetInput<F>, Output, Props, Result>;

/** A config without fields, as the define function took it before `withFields`. */
type ValuesConfig<Options extends ConfigOption, Input, Props, Result> = DefinitionConfig<Input, Input, Props, Result> & {
  readonly fields?: undefined;
} & OptionsFor<Options, Input, Input, Props, Result>;

/** A define function that also takes `fields`. `Options` are its other custom options. */
export interface FieldsDefine<Options extends ConfigOption> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetInput<F>, Props, Result>;
  <Input, Props = undefined, Result = undefined>(
    config: ValuesConfig<Options, Input, Props, Result> | ((props: Props) => ValuesConfig<Options, Input, Props, Result>),
  ): ExtendedDefinition<Options, Input, Input, Props, Result>;
  /** Only a type. It is never set at runtime. */
  readonly "~options"?: Options & FieldsOption;
  /** Only a type: the options without `fields`, whose type each form decides. */
  readonly "~others"?: Options;
  /** The custom options' keys, in the order they were added. */
  readonly optionNames: readonly string[];
}

interface LooseConfig {
  readonly fields?: Fieldset | undefined;
  readonly defaultValues?: unknown;
}

function withDefaults(config: LooseConfig): DefinitionConfig<unknown, unknown, unknown, unknown> {
  const { fields, defaultValues } = config;
  return {
    ...config,
    // `FieldsConfig` asked for every default the fields lack.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    defaultValues: fields === undefined ? defaultValues : fieldsetDefaults(fields, defaultValues as DefaultsArgs<Fieldset>[0]),
  };
}

const fieldsOption = /* @__PURE__ */ configOption<FieldsOption>("fields");

/**
 * The step that lets a define function take `fields` in place of whole
 * `defaultValues`. The form's input type and starting values come from the
 * declarations. `defaultValues` then holds only overrides, and is required when
 * a field has no default of its own. A config without `fields` works as before.
 *
 * Every instance gets new objects for the fieldset and the ones nested in it,
 * from a static config too. The defaults themselves aren't cloned.
 *
 * ```ts
 * const define = pipe(defineForm, withFields);
 * const contact = define(({ city }: { city: string }) => ({
 *   fields: { email: field("", validate(required)), address },
 *   defaultValues: { address: { city } },
 *   onSubmit: (values) => save(values.email, values.address.city),
 * }));
 * ```
 */
export function withFields<D extends AnyDefine>(define: D & CheckFree<FieldsOption, OptionsOf<D>>): FieldsDefine<OptionsOf<D>> {
  // The parameter's type already made this step's own check, which fails while `D` is generic.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const named = fieldsOption(define as unknown as typeof defineForm);
  // `withDefaults` completes every config, so the base takes it as a plain one.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = named as unknown as typeof defineForm;
  const extended = (config: LooseConfig | ((props: unknown) => LooseConfig)) =>
    // Always a callback, so a static config's defaults are also made once per instance.
    base((props: unknown) => withDefaults(typeof config === "function" ? config(props) : config));
  const result: unknown = Object.assign(extended, { optionNames: named.optionNames });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return result as FieldsDefine<OptionsOf<D>>;
}
