import { fieldsetDefaults, type DefaultsArgs, type Fieldset, type FieldsetInput } from "../fields/fieldset.js";
import { isField, type Field, type FieldError } from "../fields/field.js";
import type { FieldGroupBrand } from "../fields/fieldset.js";
import type { TextHandle } from "../fields/mask.js";
import type { FieldsetMembers } from "../fields/nested-handles.js";
import { type Nesting, nestingOf } from "../fields/nesting.js";
import { own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { DefinitionConfig, defineForm, DefinitionInstance, SubmitContext } from "./definition.js";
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
export type FieldsDefaults<F extends Fieldset> = [] extends DefaultsArgs<F>
  ? { readonly defaultValues?: DefaultsArgs<F>[0] }
  : { readonly defaultValues: DefaultsArgs<F>[0] };

/** Only nested maps need a declaration. The root and each row are already scoped. */
export type DeclaredGroups<F, Schema = never> = string extends keyof F ? unknown : {
  readonly [K in keyof F]: K extends symbol ? unknown : F[K] extends { readonly "~each": true; readonly row: infer Row }
    ? { readonly row: DeclaredGroups<Row, Schema> }
    : F[K] extends Field<unknown> | Schema ? unknown
    : F[K] extends FieldGroupBrand ? DeclaredGroups<F[K], Schema>
    : FieldError<"Wrap nested fields in fieldset().">;
};

/** A config whose input type comes from `fields`, not from `defaultValues`. */
export type FieldsConfig<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Output = FieldsetInput<F>,
  Context = SubmitContext<FieldsetInput<F>, Props>,
> = {
  readonly fields: F & DeclaredGroups<NoInfer<F>>;
} & Pick<DefinitionConfig<FieldsetInput<F>, Output, Props, Result, Context>, "onSubmit"> &
  FieldsDefaults<NoInfer<F>> &
  OptionsFor<Options, FieldsetInput<F>, Output, Props, Result>;

/** A config without fields, as the define function took it before `withFields`. */
type ValuesConfig<Options extends ConfigOption, Input, Props, Result> = DefinitionConfig<Input, Input, Props, Result> & {
  readonly fields?: undefined;
} & OptionsFor<Options, Input, Input, Props, Result>;

/** A definition whose forms have a handle for each field of a nested fieldset. */
export interface FieldsDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result>
  extends ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetInput<F>, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: FieldsetMembers<F> };
}

/** A define function that also takes `fields`. `Options` are its other custom options. */
export interface FieldsDefine<Options extends ConfigOption> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): FieldsDefinition<Options, F, Props, Result>;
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

/** Throws for a group in `fields`, at any depth, that `fieldset` didn't make. Returns the nesting of those directly in it. */
function findNesting(fields: object, path = ""): Nesting | undefined {
  let found: Nesting | undefined;
  for (const [key, node] of Object.entries(fields)) {
    const nesting = nestingOf(node);
    if (nesting) found = nesting;
    else if (!isField(node)) throw misuse(`"${path}${key}" is a plain object. Wrap a nested group of fields in fieldset().`);
    // The row of an `each` is plain, but the groups in it aren't.
    const inside: unknown = nesting ? node : own(node, "~each") && own(node, "row");
    if (typeof inside === "object" && inside) findNesting(inside, `${path}${key}.`);
  }
  return found;
}

/** Gives the forms of `definition` their nested handles. The internal `defineForm` makes ones that can't be mounted. */
const nested = <D extends { readonly "~mount"?: (...props: readonly unknown[]) => DefinitionInstance }>(definition: D): D => {
  const mount = definition["~mount"];
  if (!mount) return definition;
  return {
    ...definition,
    "~mount": (...props) => {
      const instance = mount(...props);
      // `define` mounts a headless form, whose handles have the internal arguments that nested ones pass.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const { form, "~fields": fields } = instance as DefinitionInstance & { readonly form: { readonly field: (key: string) => TextHandle } & Parameters<Nesting["fields"]>[1]; readonly "~fields"?: Fieldset };
      const nesting = fields && findNesting(fields);
      // Before anyone copies a handle. Those in groups and rows get theirs when they are made.
      // A group has no `~mask`.
      for (const [key, node] of Object.entries<Pick<Field<unknown>, "~mask">>(fields ?? {})) node["~mask"]?.(form.field(key));
      return nesting ? { ...instance, form: { ...form, field: nesting.fields(fields, form) } } : instance;
    },
  };
};

const fieldsOption = /* @__PURE__ */ configOption<FieldsOption>("fields");

/**
 * The step that lets a define function take `fields` in place of whole
 * `defaultValues`. The form's input type and starting values come from the
 * declarations. `defaultValues` then holds only overrides, and is required when
 * a field has no default of its own. A config without `fields` works as before.
 *
 * Wrap a nested group in `fieldset`. Its handle has a `field` of its own, as in
 * `form.field("address").field("city")`. A plain object there makes the mount
 * throw. A field declared with an object as its value stays one field.
 *
 * Every instance gets new objects for the fieldset and the ones nested in it,
 * from a static config too. The defaults themselves aren't cloned.
 *
 * ```ts
 * const defineFields = withFields(define);
 * const contact = defineFields(({ city }: { city: string }) => ({
 *   fields: { email: field(""), address: fieldset({ city: field("") }) },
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
    nested(base((props: unknown) => withDefaults(typeof config === "function" ? config(props) : config)));
  const result: unknown = Object.assign(extended, named);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return result as FieldsDefine<OptionsOf<D>>;
}
