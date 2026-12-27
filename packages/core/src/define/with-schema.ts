import type { FormError } from "../errors.js";
import type { DefaultFactory } from "../fields/default-factory.js";
import type { EachField } from "../fields/each.js";
import { type Field, type FieldError, type FieldInput, isField } from "../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FieldsetHandles, FieldsetMembers } from "../fields/nested-handles.js";
import { nest, nestingOf } from "../fields/nesting.js";
import { isSchema, schemaField, type SchemaField } from "../fields/schema.js";
import { hasOwn, isPlainObject, own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { CheckSiblings, FieldsetResult } from "../validation/fieldset.js";
import { formLevel, validateWhole } from "../validation/whole-schema.js";
import type { IsUnion, LeafValue } from "../value.js";
import type { DefinitionConfig, DefinitionInstance } from "./definition.js";
import { type CheckFree, type ConfigOption, type ExtendedDefinition, type OptionError, type OptionsFor, refuseTaken } from "./extension.js";
import type { BlurOf, TimedMembers } from "./field-timing.js";
import type { DeclaredGroups, FieldsDefaults, FieldsOption } from "./with-fields.js";
import type { RowsMember, ValidatedKind, WholeChecks } from "./with-validation.js";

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
type ReadDefault = { readonly value: unknown } | undefined;

export interface SchemaOptions<S extends StandardSchemaV1, Read extends ReadDefault = ReadDefault> {
  /**
   * Called for each schema whose default neither the form nor a field gives,
   * once per instance. Annotate its parameter with the schemas that have one.
   * For any other schema the config then has to give the default.
   */
  readonly defaultOf?: DefaultOf<S, Read> | undefined;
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

/** `N`, or a field that fits when `CheckOverride` refuses it, so that only the override is an error and not `defaultValues` too. */
type Override<N, Value> = N extends StandardSchemaV1
  ? Field<Value, Value> & DefaultFactory<Value>
  : [InputOfNode<N>] extends [Value]
    ? N
    : Field<Value, Value> & DefaultFactory<Value>;

/** The fields of a form with a schema for all of them. A key that is optional in the schema is a field that may hold undefined. */
type WholeFields<Input, F, Extra, Has> = Flat<
  {
    readonly [K in keyof Required<Input>]: K extends keyof Input
      ? WholeField<K extends keyof F ? Override<F[K], Input[K]> : Field<Input[K], Input[K]>, K, Has>
      : never;
  } & Extra
>;

type WholeField<N, K, Has> = [K] extends [Has] ? Defaulted<N> : N;

/** The schema of the whole form. Undefined when `fields` declares everything. */
type Whole = StandardSchemaV1 | undefined;

/** Every field of the form, as the steps before `withSchema` get them. */
export type FormFields<S extends Whole, F, X, Known, Read = ReadDefault> = Extract<
  S extends StandardSchemaV1
    ? WholeFields<StandardSchemaV1.InferInput<S>, F, SchemaFields<X, Known>, ReadKeys<S, Known, Read>>
    : SchemaFields<F, Known>,
  Fieldset
>;

/** The form's output with the extra fields in each member of the schema's. */
type WithExtra<Output, X> = [keyof X] extends [never] ? Output : Output extends unknown ? Flat<Output & FieldsetOutput<X>> : never;

/** What the form submits. */
export type FormOutput<S extends Whole, F, X, Known> = S extends StandardSchemaV1
  ? WithExtra<StandardSchemaV1.InferOutput<S>, SchemaFields<X, Known>>
  : FieldsetOutput<SchemaFields<F, Known>>;

/** `true` when `N` is or contains a field that a schema or `submitWhen` gives an output of its own. */
type HasOwnOutput<N> =
  N extends Field<unknown>
    ? N extends { readonly schema: StandardSchemaV1 } | { readonly "~submitWhen": unknown }
      ? true
      : N extends EachField<infer Row>
        ? HasOwnOutput<Row>
        : false
    : true extends { [K in keyof N]: HasOwnOutput<N[K]> }[keyof N]
      ? true
      : false;

type InputOfNode<N> = N extends Field<unknown> ? FieldInput<N> : FieldsetInput<N>;

/** Refuses what an override can't change. `unknown` for a field that fits the schema. */
type CheckOverride<K, N, Input> = K extends keyof Input
  ? N extends StandardSchemaV1
    ? FieldError<"The form's schema already validates this field.">
    : HasOwnOutput<N> extends true
      ? FieldError<"The form's schema makes this field's output, so it can't have a schema or submitWhen.">
      : [InputOfNode<N>] extends [Input[K]]
        ? unknown
        : FieldError<"This field's value doesn't fit the form's schema.">
  : FieldError<"The form's schema has no such field. Declare it in extraFields.">;

type AnyKey<T> = T extends unknown ? keyof T : never;

type CheckExtra<K, Input, Output> = K extends keyof Input
  ? FieldError<"The form's schema has this field. Declare it in fields.">
  : [Output] extends [LeafValue | readonly unknown[]]
    ? FieldError<"The schema's output has to be an object to add a field to it.">
    : K extends AnyKey<Output>
      ? FieldError<"The schema's output already has this key.">
      : unknown;

/** `unknown` for a schema whose input is one object with known keys. */
type CheckWhole<Input> =
  true extends IsUnion<Input>
    ? FieldError<"A union has no fixed fields. Use it as one field in fields.">
    : [Input] extends [LeafValue | readonly unknown[]]
      ? FieldError<"The schema of a form has to take an object.">
      : string extends keyof Input
        ? FieldError<"The schema of a form has to name its fields.">
        : unknown;

type CheckConfig<S extends Whole, F, X, Known, Read> = S extends StandardSchemaV1
  ? {
      readonly schema: CheckWhole<StandardSchemaV1.InferInput<S>>;
      readonly fields?: { readonly [K in keyof F]: CheckOverride<K, F[K], StandardSchemaV1.InferInput<S>> } & Pick<
        CheckSiblings<FormFields<S, F, X, Known, Read>>,
        keyof F & keyof CheckSiblings<FormFields<S, F, X, Known, Read>>
      >;
      readonly extraFields?: {
        readonly [K in keyof X]: CheckExtra<K, StandardSchemaV1.InferInput<S>, StandardSchemaV1.InferOutput<S>>;
      } & Pick<CheckSiblings<FormFields<S, F, X, Known, Read>>, keyof X & keyof CheckSiblings<FormFields<S, F, X, Known, Read>>>;
    }
  : {
      readonly fields: CheckSiblings<SchemaFields<F, Known>>;
      readonly extraFields?: FieldError<"Without a schema for the form, every field goes in fields.">;
    };

/** The config of a form after `withSchema`. */
export type SchemaConfig<Options extends ConfigOption, Known, S extends Whole, F, X, Props, Result, Read = ReadDefault> = {
  /** Validates the whole form and makes its output. The form's fields are the keys of its input. */
  readonly schema?: S;
  /** With `schema`, replaces some of its fields, for a default, checks or rows. Without it, declares every field. */
  readonly fields?: F & DeclaredGroups<NoInfer<F>, StandardSchemaV1>;
  /** Fields that `schema` doesn't have. It isn't given their values, and their output is added to its own. */
  readonly extraFields?: X & DeclaredGroups<NoInfer<X>, StandardSchemaV1>;
} & CheckConfig<S, F, X, Known, Read> &
  // Without `NoInfer`, an annotated parameter of `onSubmit` is a place to infer the fields from.
  Pick<DefinitionConfig<NoInfer<FieldsetInput<FormFields<S, F, X, Known, Read>>>, NoInfer<FormOutput<S, F, X, Known>>, Props, Result>, "onSubmit"> &
  FieldsDefaults<NoInfer<FormFields<S, F, X, Known, Read>>> &
  OptionsFor<Options, FieldsetInput<FormFields<S, F, X, Known, Read>>, FormOutput<S, F, X, Known>, Props, Result>;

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
export type SchemaFormMembers<Kind extends ValidatedKind, S extends Whole, F extends Fieldset, Output, E = FormError> = RowsMember<F, Kind["rows"], BlurOf<Kind["timed"]>> &
  (Kind["timed"] extends true
    ? S extends StandardSchemaV1
      ? WholeTimedMembers<F, Output>
      : TimedMembers<F>
    : S extends StandardSchemaV1
      ? { readonly field: FieldsetHandles<F & FormLevel, E> }
      : FieldsetMembers<F, E>);

/** A definition made after `withSchema`. */
export interface SchemaFormDefinition<Kind extends ValidatedKind, S extends Whole, F extends Fieldset, Output, Props, Result>
  extends ExtendedDefinition<Kind["options"] & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: SchemaFormMembers<Kind, S, F, Output> };
}

/** A define function that takes schemas as fields, or one schema for the whole form. */
export type SchemaDefine<Kind extends ValidatedKind, Known, Read = ReadDefault> = <
  S extends Whole = undefined,
  F extends SchemaFieldset = {},
  X extends SchemaFieldset = {},
  Props = undefined,
  Result = undefined,
>(
  config:
    | SchemaConfig<Kind["options"], Known, S, F, X, Props, Result, Read>
    | ((props: Props) => SchemaConfig<Kind["options"], Known, S, F, X, Props, Result, Read>),
) => SchemaFormDefinition<Kind, S, FormFields<S, F, X, Known, Read>, FormOutput<S, F, X, Known>, Props, Result>;

/** `unknown` when `withValidation` or `withTimedValidation` made `D`. */
type NeedsValidation<D> = "~validated" extends keyof D
  ? unknown
  : "optionNames" extends keyof D
    ? OptionError<"Add withValidation or withTimedValidation before this step.">
    : OptionError<"Use withSchema once, after validation and before submission.">;

/** The step that `withSchema` returns. */
export type SchemaStep<Known, Read> = <D extends object>(
  define: D & NeedsValidation<D> & CheckFree<WholeOptions, KindOf<D>["options"]>,
) => SchemaDefine<KindOf<D>, Known, Read>;

type KindOf<D> = D extends { readonly "~validated": infer Kind extends ValidatedKind } ? Kind : ValidatedKind;

/** The options that this step adds. `withFields` already refused another `fields`. */
interface WholeOptions extends ConfigOption {
  readonly schema?: unknown;
  readonly extraFields?: unknown;
}

interface LooseConfig extends WholeChecks {
  readonly schema?: StandardSchemaV1 | undefined;
  readonly fields?: SchemaFieldset | undefined;
  readonly extraFields?: SchemaFieldset | undefined;
  readonly defaultValues?: object | undefined;
}

type LooseDefaultOf = DefaultOf<StandardSchemaV1> | undefined;

const hasDefault = (field: object) => hasOwn(field, "createDefault") || hasOwn(field, "defaultValue");

/** Makes a field of every schema in `node`, and gives those without a default the one `defaultOf` reads. */
function toFields(node: SchemaFieldset, defaultOf: LooseDefaultOf, path: readonly string[] = []): Fieldset {
  const fields: Fieldset = Object.fromEntries(
    Object.entries(node).map(([key, child]) => {
      const at = [...path, key];
      if (!isField(child) && !isSchema(child)) {
        // `fieldsetDefaults` refuses what isn't an object either.
        return [key, isPlainObject(child) ? toFields(child, defaultOf, at) : child];
      }
      const field = isField(child) ? child : schemaField(child);
      const schema = own(field, "schema");
      if (!defaultOf || !isSchema(schema) || hasDefault(field)) return [key, field];
      const createDefault = () => {
        const found = defaultOf(schema);
        if (!found) throw misuse(`"${at.join(".")}" has no default. Declare one on the field or pass it in.`);
        return found.value;
      };
      return [key, { ...field, createDefault }];
    }),
  );
  // Converting schema leaves rebuilds the map. Carry over its group marker.
  return nest(fields, nestingOf(node));
}

/** Throws for an override whose output would be lost, as its type says. */
function refuseOutput(node: unknown, path: string): void {
  if (!isPlainObject(node)) return;
  if (isSchema(node) || (isField(node) && (isSchema(own(node, "schema")) || hasOwn(node, "~submitWhen")))) {
    throw misuse(`The form's schema makes the output of "${path}", so its field can't have a schema or submitWhen.`);
  }
  const inside = isField(node) ? (own(node, "~each") === true ? own(node, "row") : undefined) : node;
  for (const [key, child] of Object.entries(inside ?? {})) refuseOutput(child, `${path}.${key}`);
}

/** `given` with what `found` has for the fields that neither it nor their declaration has a default for. */
function fill(fields: Fieldset, given: unknown, found: unknown): unknown {
  if (!isPlainObject(given) || !isPlainObject(found)) return given;
  const added = Object.entries(fields).flatMap(([key, node]) => {
    if (!isField(node)) return hasOwn(found, key) ? [[key, fill(node, hasOwn(given, key) ? own(given, key) : {}, own(found, key))]] : [];
    return hasOwn(given, key) || hasDefault(node) || !hasOwn(found, key) ? [] : [[key, own(found, key)]];
  });
  return { ...given, ...Object.fromEntries(added) };
}

/**
 * Makes the form throw for a field that isn't in `fields`. The types allow one
 * when `defaultOf` left out its key, which they can't tell. Its handle would
 * look fine but never show an error.
 */
const refuseMissing = (fields: Fieldset) => <Form extends { readonly field: (key: never) => unknown }>(form: Form): Form => ({
  ...form,
  // A bound record may carry metadata outside the schema. Let the binding
  // mirror those keys without offering unvalidated handles to callers.
  "~storeField": form.field,
  field(key: never) {
    if (!hasOwn(fields, key)) throw misuse(`The form has no field "${String(key)}". Give it a default in defaultValues or fields, or return its key from defaultOf.`);
    return form.field(key);
  },
});

/** Turns a config with a schema for the whole form into one whose fields all are declared. */
function wholeConfig({ schema, fields = {}, extraFields = {}, defaultValues = {}, ...rest }: LooseConfig & { readonly schema: StandardSchemaV1 }, defaultOf: LooseDefaultOf) {
  const read = defaultOf?.(schema);
  // A reader shared with individual fields may only supply scalar defaults.
  const found = isPlainObject(read?.value) ? read.value : {};
  // Standard Schema can't list a schema's keys, but the types ask for a default of each.
  const given = Object.keys({ ...found, ...fields, ...defaultValues });
  if (defaultOf && !given.length) throw misuse("The form's schema has no default. Pass defaultValues.");
  const extras = toFields(extraFields, defaultOf);
  for (const key of Object.keys(extras)) {
    if (hasOwn(found, key) || hasOwn(fields, key)) throw misuse(`"${key}" is a field of the form's schema, so it can't be in extraFields.`);
  }
  refuseOutput(fields, "fields");
  const names = given.filter((key) => !hasOwn(extras, key));
  const plain: Field<unknown> = { "~field": true, checks: [] };
  // `refuseOutput` left no schema in it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const all: Fieldset = { ...Object.fromEntries(names.map((key) => [key, own(fields, key) ?? plain])), ...extras } as Fieldset;
  // A refinement may read any field, so an edit to one can change the issues of all.
  const every = Object.fromEntries(names.map((key) => [key, true]));
  // Not enumerable, so that a group doesn't get a field of that name.
  const dependent = (node: object): object => Object.defineProperty({ ...node }, "~dependsOn", { value: Object.assign({}, own(node, "~dependsOn"), every) });
  // As above. The copies are still fields and groups.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const checked = { ...all, ...Object.fromEntries([...names, formLevel].map((key) => [key, dependent(own(all, key) ?? plain)])) } as Fieldset;
  return {
    ...rest,
    fields: all,
    defaultValues: fill(all, defaultValues, found),
    "~checks": { fields: checked, validate: validateWhole(schema, all, extras), finish: refuseMissing(checked) },
  };
}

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
 * **One schema for the form.** `schema` runs on the whole form, so its
 * refinements run, and `onSubmit` gets what it returns. `fields` replaces some
 * of its fields to give them a default, more checks or rows. They have no
 * schema, since the form's validates them. `extraFields` adds fields. The
 * schema doesn't get those, and their output is added to its own.
 *
 * ```ts
 * const signup = defineForm({
 *   schema: user.refine(samePassword, { path: ["again"], message: "Different" }),
 *   fields: { name: field("Ada", validateAsync(free)) },
 *   extraFields: { terms: field(false, validate(accepted)) },
 *   defaultValues: { email: "", password: "", again: "" },
 *   onSubmit: (values) => save(values),
 * });
 * ```
 *
 * An issue without a field, such as that of a refinement without a `path`, is
 * in the errors of `form.field("")`.
 *
 * **Defaults.** Standard Schema doesn't have them, so `defaultValues` or a
 * field gives each. Pass `defaultOf` to read them from the schemas. It runs for
 * every form instance, and only where the form and the field give none, except
 * that a schema for the whole form is always read. That one's value has to have
 * every key, undefined for one without a default. When its type tells the keys,
 * TypeScript asks for the others in `defaultValues`. When it doesn't, a key that
 * nothing gives isn't a field of the form, and `form.field` throws for it.
 *
 * ```ts
 * const withZod = () => withSchema({ defaultOf: (schema: z.ZodString | z.ZodBoolean) => ({ value: schema instanceof z.ZodString ? "" : false }) });
 * ```
 */
export function withSchema<Known extends StandardSchemaV1 = never, Read extends ReadDefault = ReadDefault>({ defaultOf }: SchemaOptions<Known, Read> = {}): SchemaStep<Known, Read> {
  // `FormFields` gives only the schemas in `Known` a default, so it gets no others unless a default is missing.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const read = defaultOf as LooseDefaultOf;
  const resolve = (config: LooseConfig): object =>
    config.schema ? wholeConfig({ ...config, schema: config.schema }, read) : { ...config, fields: toFields(config.fields ?? {}, read) };
  const step =
    (define: (config: (props: unknown) => object) => unknown) => {
      refuseTaken(define, "schema");
      refuseTaken(define, "extraFields");
      return (config: LooseConfig | ((props: unknown) => LooseConfig)) =>
        define((props) => resolve(typeof config === "function" ? config(props) : config));
    };
  // The types say how the steps before this one see the config.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return step as never;
}
