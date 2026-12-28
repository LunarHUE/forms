import type { DefaultFactory } from "../fields/default-factory.js";
import type { EachField } from "../fields/each.js";
import type { Field, FieldError, FieldInput } from "../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FieldsetHandles } from "../fields/nested-handles.js";
import type { SchemaField } from "../fields/schema.js";
import { isPlainObject, own } from "../internal/equality.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { CheckSiblings, FieldsetResult } from "../validation/fieldset.js";
import type { IsUnion, LeafValue } from "../value.js";
import type { DefinitionConfig, DefinitionInstance } from "./definition.js";
import type { ConfigOption, ExtendedDefinition, OptionError, OptionsFor } from "./extension.js";
import type { BlurOf, TimedMembers } from "./field-timing.js";
import { toFields } from "./schema-fields.js";
import { type LooseReader, schemaStep } from "./schema-step.js";
import type { DeclaredGroups, FieldsDefaults, FieldsOption } from "./with-fields.js";
import type { FieldsetError } from "./with-output.js";
import type { RowsMember, ValidatedKind, ValidatedMembers } from "./with-validation.js";

/** Fields by name, where a Standard Schema can stand for the field that `schemaField` makes from it. */
export interface SchemaFieldset {
  readonly [name: string]: Field<unknown> | StandardSchemaV1 | SchemaFieldset;
}

/**
 * Reads the value that a form starts from out of a schema. It returns
 * undefined for a schema without one, so a default of undefined is
 * `{ value: undefined }`. The value is the schema's input, not its output.
 */
export type DefaultOf<S extends StandardSchemaV1, Read extends ReadDefault = ReadDefault> = (this: void, schema: S) => Read;

/** What `DefaultOf` returns. */
export type ReadDefault = { readonly value: unknown } | undefined;

/**
 * Lists the names of the fields that a schema for the whole form takes.
 * `names` are those of the fields in `merge`. Return undefined for a schema that
 * it can't read. `merge` then throws, since it can't tell a field that it adds.
 */
export type ListKeys = (this: void, schema: StandardSchemaV1, names: readonly string[]) => readonly string[] | undefined;

/**
 * How `withSchema` reads what Standard Schema doesn't tell. Both members are
 * optional. `zodReader` and `valibotReader` are readers of their libraries.
 */
export interface SchemaReader<S extends StandardSchemaV1 = StandardSchemaV1, Read extends ReadDefault = ReadDefault> {
  /**
   * Called for each schema whose default neither the form nor a field gives,
   * once per instance. Annotate its parameter with the schemas that have one.
   * For any other schema the config then has to give the default.
   */
  readonly defaultOf?: DefaultOf<S, Read> | undefined;
  /** Called for the schema in `merge`. Without it, `merge` can't add fields that the schema lacks. */
  readonly keysOf?: ListKeys | undefined;
}

/**
 * The reader of one schema library. `withSchema` takes a `defaultOf` beside it,
 * whose parameter is `~custom` here. Only `defaultOf` and `keysOf` exist at
 * runtime. An interface that extends this one computes the rest from `this["~custom"]`.
 */
export interface LibraryReader<Base extends StandardSchemaV1 = StandardSchemaV1> {
  readonly defaultOf: (this: void, schema: StandardSchemaV1, whole?: boolean, custom?: DefaultOf<never>) => ReadDefault;
  readonly keysOf: ListKeys;
  /** Only a type: what a custom `defaultOf` can take. */
  readonly "~base": Base;
  /** Only a type: the schemas that the custom `defaultOf` takes. */
  readonly "~custom": unknown;
  /** Only a type: the schemas that have a default. */
  readonly "~known": unknown;
  /** Only a type: what tells the keys of a whole form that have one. */
  readonly "~read": ReadDefault;
}

/** What `withSchema` takes after a library's reader. */
export interface ReaderOptions<Custom extends StandardSchemaV1> {
  /**
   * Gives a default to schemas that declare none. Annotate its parameter with
   * the schemas it has one for. It is called with others too, so check the
   * schema and return undefined for those.
   */
  readonly defaultOf?: DefaultOf<Custom> | undefined;
  /** Lists the keys of schemas that the reader can't, or lists wrong. The reader lists those it returns undefined for. */
  readonly keysOf?: ListKeys | undefined;
}

/** In the reads of a reader that has `keysOf`. Only a type. */
export interface ListsKeys {
  readonly value: never;
  readonly "~lists": true;
}

/** What `merge` returns: a schema for the whole form, with fields that replace some of its own or add to them. */
export interface Merged<S extends StandardSchemaV1 = StandardSchemaV1, F = {}> {
  /** Internal. Makes the fields and checks of one instance. */
  readonly "~merge": (config: object, reader: LooseReader) => object;
  /** Only a type. */
  readonly "~merged"?: { readonly schema: S; readonly fields: F };
}

type Flat<T> = { [K in keyof T]: T[K] };

/** `F` with the fields and schemas in it as fields. Those whose schema fits `Known` have a default. */
export type SchemaFields<T, Known> = { readonly [K in keyof T]: SchemaNode<T[K], Known> };

type SchemaNode<N, Known> =
  N extends Field<unknown>
    ? N extends { readonly schema: infer S extends StandardSchemaV1 }
      ? [S] extends [Known]
        ? N & DefaultFactory<FieldInput<N>>
        : N
      : N
    : N extends StandardSchemaV1
      ? [N] extends [Known]
        ? SchemaField<N> & DefaultFactory<StandardSchemaV1.InferInput<N>>
        : SchemaField<N>
      : SchemaFields<N, Known>;

/** `N` as it is when a schema for the whole form gives its default. */
type Defaulted<N> = N extends Field<unknown> ? N & DefaultFactory<FieldInput<N>> : { readonly [K in keyof N]: Defaulted<N[K]> };

type RequiredKey<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];

/**
 * The keys that a default of type `Value` has for certain. All of them for an
 * unknown value, which then has to have them, as `withSchema` says. Only
 * objects count, since the same `defaultOf` also reads the schemas of fields.
 */
type KeysOf<Value> = unknown extends Value ? PropertyKey : RequiredKey<Exclude<Extract<Value, object>, readonly unknown[]>>;

/**
 * What `defaultOf` returns when the keys depend on the schema. A library's step
 * extends it and computes `~keys` from `this["~schema"]`, the schema of the
 * whole form. Only a type.
 */
export interface KeyedRead {
  readonly value: unknown;
  readonly "~schema": unknown;
  readonly "~keys": unknown;
}

/** The keys of the whole form for which `defaultOf` gives a default. */
type ReadKeys<S, Known, Read> = [Read] extends [KeyedRead]
  ? (Read & { readonly "~schema": S })["~keys"]
  : [S] extends [Known]
    ? KeysOf<NonNullable<Read>["value" & keyof NonNullable<Read>]>
    : never;

/** `N`, or a field that fits when `CheckMember` refuses it, so that only the override is an error and not `defaultValues` too. */
type Override<N, Value> = N extends StandardSchemaV1
  ? Field<Value, Value> & DefaultFactory<Value>
  : [InputOfNode<N>] extends [Value]
    ? N
    : Field<Value, Value> & DefaultFactory<Value>;

/**
 * The input that a form with this schema has. A loose object has only the keys that it names. An input of `unknown`,
 * such as that of a preprocessed object, has the keys in `F`, whose fields then decide the types.
 */
type WholeInput<Input, F> = unknown extends Input ? { [K in keyof F]: unknown } : NamedKeys<Input>;

/** `T` without an index signature. */
type NamedKeys<T> = T extends unknown
  ? string extends keyof T
    ? { [K in keyof T as string extends K ? never : number extends K ? never : symbol extends K ? never : K]: T[K] }
    : T
  : never;

/**
 * What the field at `K` holds. The form always gives the schema every key, so an optional one
 * holds undefined only if the schema takes it there, which an exact optional key doesn't.
 */
type HeldValue<Input, K extends keyof Input> = {} extends Pick<Input, K>
  ? { [P in K]: undefined } extends Pick<Input, K>
    ? Input[K]
    : Exclude<Input[K], undefined>
  : Input[K];

/** The fields of a form with a schema for all of them. */
type WholeFields<Input, F, Extra, Has> = Flat<
  {
    readonly [K in keyof Required<Input>]: K extends keyof Input
      ? WholeField<K extends keyof F ? Override<F[K], HeldValue<Input, K>> : Field<HeldValue<Input, K>, HeldValue<Input, K>>, K, Has>
      : never;
  } & Extra
>;

type WholeField<N, K, Has> = [K] extends [Has] ? Defaulted<N> : N;

/** The schema of the whole form. Undefined when `fields` declares everything. */
type Whole = StandardSchemaV1 | undefined;

/** What `fields` can be: a map of fields and schemas, or what `merge` made. */
export type SchemaFieldsInput = SchemaFieldset | Merged<StandardSchemaV1, SchemaFieldset>;

/** The schema in what `merge` made. Undefined for a map. */
export type SchemaPart<M> = M extends Merged<infer S, infer _F> ? S : undefined;
type InputKey<S extends StandardSchemaV1, F> = keyof WholeInput<StandardSchemaV1.InferInput<S>, F>;
/** The fields in `merge` that replace one of the schema's. All of a map's. */
type OverridesOf<M> = M extends Merged<infer S, infer F> ? { readonly [K in keyof F as K extends InputKey<S, F> ? K : never]: F[K] } : M;
/** The fields in `merge` that the schema doesn't have. */
type ExtrasOf<M> = M extends Merged<infer S, infer F> ? { readonly [K in keyof F as K extends InputKey<S, F> ? never : K]: F[K] } : {};

type PartFields<S extends Whole, F, X, Known, Read> = Extract<
  S extends StandardSchemaV1
    ? WholeFields<WholeInput<StandardSchemaV1.InferInput<S>, F>, F, SchemaFields<X, Known>, ReadKeys<S, Known, Read>>
    : SchemaFields<F, Known>,
  Fieldset
>;

/** Every field of the form, as the steps before `withSchema` get them. `M` is what the config has in `fields`. */
export type FormFields<M, Known, Read = ReadDefault> = PartFields<SchemaPart<M>, OverridesOf<M>, ExtrasOf<M>, Known, Read>;

/** The form's output with the extra fields in each member of the schema's. */
type WithExtra<Output, X> = [keyof X] extends [never] ? Output : Output extends unknown ? Flat<Output & FieldsetOutput<X>> : never;

type PartOutput<S extends Whole, F, X, Known> = S extends StandardSchemaV1
  ? WithExtra<StandardSchemaV1.InferOutput<S>, SchemaFields<X, Known>>
  : FieldsetOutput<SchemaFields<F, Known>>;

/** What the form submits. */
export type FormOutput<M, Known> = PartOutput<SchemaPart<M>, OverridesOf<M>, ExtrasOf<M>, Known>;

/** `true` when `N` is or contains a field that a schema or `submitWhen` gives an output of its own. */
type HasOwnOutput<N> =
  N extends Field<unknown>
    ? N extends { readonly schema: StandardSchemaV1 } | { readonly "~submitWhen": unknown }
      ? true
      : N extends EachField<infer Row>
        ? HasOwnOutput<Row>
        : false
    : // Collects names, since TypeScript never finishes `true extends` a map of `SchemaFieldset`, which contains itself.
      [{ [K in keyof N]-?: true extends HasOwnOutput<N[K]> ? K : never }[keyof N]] extends [never]
      ? false
      : true;

type InputOfNode<N> = N extends Field<unknown> ? FieldInput<N> : FieldsetInput<N>;

type AnyKey<T> = T extends unknown ? keyof T : never;

/** Refuses what a field in `merge` can't be. `unknown` for one that fits the schema, or that the schema doesn't have. */
type CheckMember<K, N, Input, Output> = K extends keyof Input
  ? N extends StandardSchemaV1
    ? FieldError<"The form's schema already validates this field.">
    : HasOwnOutput<N> extends true
      ? FieldError<"The form's schema makes this field's output, so it can't have a schema or submitWhen.">
      : [InputOfNode<N>] extends [HeldValue<Input, K>]
        ? unknown
        : FieldError<"This field's value doesn't fit the form's schema.">
  : [Output] extends [LeafValue | readonly unknown[]]
    ? FieldError<"The schema's output has to be an object to add a field to it.">
    : K extends AnyKey<NamedKeys<Output>>
      ? FieldError<"The schema's output already has this key.">
      : unknown;

/** `unknown` for a schema whose input is one object with known keys, or whose keys `F` names. */
export type CheckWhole<Input, F> =
  unknown extends Input
    ? [keyof F] extends [never]
      ? FieldError<"The type of this schema's input is unknown. Declare every field of it in merge.">
      : unknown
    : true extends IsUnion<Input>
      ? FieldError<"A union has no fixed fields. Use it as one field in fields.">
      : [Input] extends [LeafValue | readonly unknown[]]
        ? FieldError<"The schema of a form has to take an object.">
        : string extends keyof Input
          ? [keyof NamedKeys<Input>] extends [never]
            ? FieldError<"The schema of a form has to name its fields.">
            : unknown
          : unknown;

/** What `merge` checks its fields against. It knows no reader, and needs none to tell the values. */
export type CheckMerge<S extends StandardSchemaV1, F> = {
  readonly [K in keyof F]: CheckMember<K, F[K], WholeInput<StandardSchemaV1.InferInput<S>, F>, StandardSchemaV1.InferOutput<S>>;
} & Pick<CheckSiblings<FormFields<Merged<S, F>, never>>, keyof F & keyof CheckSiblings<FormFields<Merged<S, F>, never>>>;

/**
 * The schema's own fields, which `merge` adds to its parameter so that an editor
 * suggests their names. It refuses nothing: `CheckMerge` checks the values.
 */
export type SuggestedFields<S extends StandardSchemaV1> = { readonly [K in keyof WholeInput<StandardSchemaV1.InferInput<S>, {}>]?: unknown };

/** Whether the reader of a step can list a schema's keys, which `merge` needs to add a field. */
type CanList<Read> = [Read] extends [KeyedRead] ? true : [Extract<Read, ListsKeys>] extends [never] ? false : true;

type CheckFields<M, Known, Read> =
  M extends Merged<StandardSchemaV1, unknown>
    ? [Exclude<keyof M, keyof Merged>] extends [never]
      ? [keyof ExtrasOf<M>] extends [never]
        ? unknown
        : CanList<Read> extends true
          ? unknown
          : FieldError<"Only a reader with keysOf can tell which fields a schema lacks. Pass one to withSchema, such as zodReader.">
      : FieldError<"Add fields in merge(schema, fields), not beside it.">
    : DeclaredGroups<M, StandardSchemaV1> & CheckSiblings<SchemaFields<M, Known>>;

/** The config of a form after `withSchema`. */
export type SchemaConfig<Options extends ConfigOption, Known, M, Props, Result, Read = ReadDefault> = {
  /** A map that declares every field, where a schema stands for its field. Or `merge(schema, fields)`, for one schema that validates the whole form. */
  readonly fields: M & CheckFields<NoInfer<M>, Known, Read>;
} & Pick<DefinitionConfig<NoInfer<FieldsetInput<FormFields<M, Known, Read>>>, NoInfer<FormOutput<M, Known>>, Props, Result>, "onSubmit"> & // Without `NoInfer`, an annotated parameter of `onSubmit` is a place to infer the fields from.
  FieldsDefaults<NoInfer<FormFields<M, Known, Read>>> &
  OptionsFor<Options, FieldsetInput<FormFields<M, Known, Read>>, FormOutput<M, Known>, Props, Result>;

/** The field that has the errors of the whole form. */
type FormLevel = { readonly "": Field<undefined, undefined> };

/** The members of a form with timed checks and a schema for all of it. */
export interface WholeTimedMembers<F extends Fieldset, Output> extends Pick<TimedMembers<F & FormLevel>, "field"> {
  readonly validate: {
    (this: void): FieldsetResult<Output> | Promise<FieldsetResult<Output>>;
    /** The output is undefined unless `keys` has every field, since the schema only makes it whole. */
    (this: void, keys: readonly (keyof F & string)[]): FieldsetResult<Output | undefined> | Promise<FieldsetResult<Output | undefined>>;
  };
}

/** What `withSchema` and the steps before it change on the mounted form. */
export type SchemaFormMembers<Kind extends ValidatedKind, S extends Whole, F extends Fieldset, Output> = RowsMember<F, Kind["rows"], BlurOf<Kind["timed"]>> &
  (Kind["timed"] extends true
    ? S extends StandardSchemaV1
      ? WholeTimedMembers<F, Output>
      : TimedMembers<F>
    : S extends StandardSchemaV1
      ? { readonly field: FieldsetHandles<F & FormLevel, FieldsetError> }
      : ValidatedMembers<F>);

/** A definition made after `withSchema`. */
export interface SchemaFormDefinition<Kind extends ValidatedKind, S extends Whole, F extends Fieldset, Output, Props, Result>
  extends ExtendedDefinition<Kind["options"] & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: SchemaFormMembers<Kind, S, F, Output> };
}

/** A define function that takes schemas as fields, or one schema for the whole form. */
export type SchemaDefine<Kind extends ValidatedKind, Known, Read = ReadDefault> = <M extends SchemaFieldsInput, Props = undefined, Result = undefined>(
  config: SchemaConfig<Kind["options"], Known, M, Props, Result, Read> | ((props: Props) => SchemaConfig<Kind["options"], Known, M, Props, Result, Read>),
) => SchemaFormDefinition<Kind, SchemaPart<M>, FormFields<M, Known, Read>, FormOutput<M, Known>, Props, Result>;

/** `unknown` when `withValidation` or `withTimedValidation` made `D`. */
export type NeedsValidation<D> = "~validated" extends keyof D
  ? unknown
  : "optionNames" extends keyof D
    ? OptionError<"Add withValidation or withTimedValidation before this step.">
    : OptionError<"Use withSchema once, after validation and before submission.">;

/** The step that `withSchema` returns. */
export type SchemaStep<Known, Read> = <D extends object>(define: D & NeedsValidation<D>) => SchemaDefine<KindOf<D>, Known, Read>;

export type KindOf<D> = D extends { readonly "~validated": infer Kind extends ValidatedKind } ? Kind : ValidatedKind;

type KnownOf<R, Custom> = (R & { readonly "~custom": Custom })["~known" & keyof R];
type ReadOf<R, Custom> = Extract<(R & { readonly "~custom": Custom })["~read" & keyof R], ReadDefault>;

/**
 * The step after `withValidation` or `withTimedValidation` that takes the
 * schemas of a Standard Schema library as they are, sync or async. Add it
 * before `withSubmission` or `withReject` if you use either.
 *
 * **Schemas as fields.** A schema in `fields` is the field that `schemaField`
 * makes from it. Spread a map of them, and replace or add fields.
 *
 * ```ts
 * const defineForm = pipe(define, withFields, withValidation, withSchema());
 * const signup = defineForm({
 *   fields: { ...user.shape, name: field("Ada", user.shape.name), invite: field("", required) },
 *   defaultValues: { email: "" },
 * });
 * ```
 *
 * A form that only does this ships no code for a schema of the whole form.
 *
 * **One schema for the form.** `merge(schema, fields)` in `fields` runs the
 * schema on the whole form, so its refinements run, and `onSubmit` gets what it
 * returns. See `merge`.
 *
 * **Defaults.** Standard Schema doesn't have them, so `defaultValues` or a
 * field gives each. A reader reads them from the schemas. `zodReader` and
 * `valibotReader` read what their schemas declare, and take a `defaultOf`
 * for the others:
 *
 * ```ts
 * withSchema(zodReader, { defaultOf: (schema: z.ZodString) => (schema instanceof z.ZodString ? { value: "" } : undefined) });
 * ```
 *
 * A reader of your own is `{ defaultOf, keysOf }`. `defaultOf` runs for every
 * form instance, and only where the form and the field give no default, except
 * that the schema in `merge` is always read. That one's value has to have every
 * key, undefined for one without a default. When its type tells the keys,
 * TypeScript asks for the others in `defaultValues`. When it doesn't, a key that
 * nothing gives isn't a field of the form, and `form.field` throws for it.
 */
export function withSchema(): SchemaStep<never, ReadDefault>;
export function withSchema<R extends LibraryReader, Custom extends R["~base"] = never>(reader: R, options?: ReaderOptions<Custom>): SchemaStep<KnownOf<R, Custom>, ReadOf<R, Custom>>;
export function withSchema<Known extends StandardSchemaV1 = never, Read extends ReadDefault = ReadDefault>(
  reader: SchemaReader<Known, Read> & { readonly keysOf: ListKeys },
): SchemaStep<Known, Read | ListsKeys>;
export function withSchema<Known extends StandardSchemaV1 = never, Read extends ReadDefault = ReadDefault>(reader: SchemaReader<Known, Read>): SchemaStep<Known, Read>;
export function withSchema(reader: LooseReader = {}, { defaultOf: custom, keysOf: list }: { readonly defaultOf?: unknown; readonly keysOf?: ListKeys | undefined } = {}): unknown {
  const { defaultOf, keysOf } = reader;
  const made: LooseReader = {
    defaultOf: custom && defaultOf ? (schema, whole) => defaultOf(schema, whole, custom) : defaultOf,
    keysOf: list ? (schema, names) => list(schema, names) ?? keysOf?.(schema, names) : keysOf,
  };
  return schemaStep((config) => {
    const { fields = {} } = config;
    const whole: unknown = isPlainObject(fields) ? own(fields, "~merge") : undefined;
    // Only `merge` makes it, and it brings the code for a schema of the whole form.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return typeof whole === "function" ? (whole as Merged["~merge"])(config, made) : { ...config, fields: toFields(fields as SchemaFieldset, made.defaultOf) };
  });
}
