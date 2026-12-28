import { fieldsetDefaults, type DefaultsArgs, type Fieldset, type FieldsetInput } from "../fields/fieldset.js";
import { isField, type Field, type FieldError, type NeedsValidation } from "../fields/field.js";
import type { FieldGroupBrand } from "../fields/fieldset.js";
import type { TextHandle } from "../fields/mask.js";
import type { FieldsetMembers } from "../fields/nested-handles.js";
import { type Nesting, nestingOf } from "../fields/nesting.js";
import { own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { IsUnion } from "../value.js";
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

type NoValidation = FieldError<"Only validation runs this field's schema and checks. Add withValidation or withTimedValidation after withFields.">;

/** Refuses fields that have a schema or a step for validation, in groups and rows too. For a form that never runs them. */
export type CheckUnvalidated<F> = string extends keyof F ? unknown : {
  readonly [K in keyof F]: K extends symbol ? unknown : [NeedsInside<F[K]>] extends [never]
    ? unknown
    : F[K] extends Field<unknown>
      ? [NeedsValidation<F[K]>] extends [never] ? { readonly row: CheckGroup<CheckUnvalidated<RowOf<F[K]>>> } : NoValidation
      : CheckGroup<CheckUnvalidated<F[K]>>;
};

/** `Checks`, which name the field. For a union of groups, the error itself, since each member would fit its own checks. */
type CheckGroup<Checks> = true extends IsUnion<Checks> ? NoValidation : Checks;

/** The fields of an array's rows. For a union, those of each member, where `infer` in a check of the whole could drop some. */
type RowOf<N> = N extends { readonly "~each": true; readonly row: infer Row } ? Row : never;

/** What a field or a group needs, at any depth. Never when it works without validation. */
type NeedsInside<N> = N extends Field<unknown>
  ? NeedsValidation<N> | NeedsInside<RowOf<N>>
  : N extends unknown
    ? string extends keyof N ? never : { [K in keyof N]-?: K extends symbol ? never : NeedsInside<N[K]> }[keyof N]
    : never;

/** A config whose input type comes from `fields`, not from `defaultValues`. */
export type FieldsConfig<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Output = FieldsetInput<F>,
  Context = SubmitContext<FieldsetInput<F>, Props>,
  /** `unknown` for a form that validates. */
  Checks = CheckUnvalidated<NoInfer<F>>,
> = {
  readonly fields: F & DeclaredGroups<NoInfer<F>> & Checks;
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
  <Input, Props = undefined, Result = undefined>(
    config: ValuesConfig<Options, Input, Props, Result> | ((props: Props) => ValuesConfig<Options, Input, Props, Result>),
  ): ExtendedDefinition<Options, Input, Input, Props, Result>;
  // Last, since TypeScript reports the errors of the last signature. The other one explains nothing about a field.
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): FieldsDefinition<Options, F, Props, Result>;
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
 * It doesn't run schemas or checks, so TypeScript refuses a field that has them
 * until `withValidation` or `withTimedValidation` follows. Defaults and masks work without.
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
