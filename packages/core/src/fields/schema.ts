import type { StandardSchemaV1 } from "../standard-schema.js";
import type { DefaultField, Field, FieldInput, FieldOutput } from "./field.js";

/** A schema can be a function. */
export const isSchema = (value: unknown): value is StandardSchemaV1 =>
  ((typeof value === "object" && value !== null) || typeof value === "function") && "~standard" in value;

/** The issue's own path as plain keys. */
export const issuePath = ({ path = [] }: StandardSchemaV1.Issue): readonly PropertyKey[] =>
  path.map((segment) => (typeof segment === "object" ? segment.key : segment));

/** A field that a Standard Schema validates. It is edited as the schema's input and submits its output. */
export interface SchemaField<S extends StandardSchemaV1 = StandardSchemaV1>
  extends Field<StandardSchemaV1.InferInput<S>, StandardSchemaV1.InferOutput<S>> {
  /** The schema as it was given, so a library's own tools can read it. */
  readonly schema: S;
}

/** A schema field that declares its own default. */
export interface DefaultSchemaField<S extends StandardSchemaV1 = StandardSchemaV1>
  extends SchemaField<S>,
    DefaultField<StandardSchemaV1.InferInput<S>, StandardSchemaV1.InferOutput<S>> {}

/**
 * Declares a field from a Standard Schema, sync or async. `defaultValue` is
 * the schema's input and isn't validated. Standard Schema can't report a
 * default, so without one the form has to supply it, even if the schema has
 * its own. An explicit undefined counts as a default.
 *
 * Add steps with `field`. A helper for one schema library can read the default
 * from the schema and pass it on.
 *
 * ```ts
 * const email = field(schemaField(emailSchema, ""), limit(40));
 * const role = schemaField(roleSchema);
 *
 * const defineChecked = pipe(define, withFields, withRows, withValidation);
 * const contact = defineChecked({ fields: { email, role }, defaultValues: { role: "user" } });
 * ```
 */
export function schemaField<S extends StandardSchemaV1>(schema: S): SchemaField<S>;
export function schemaField<S extends StandardSchemaV1>(
  schema: S,
  defaultValue: StandardSchemaV1.InferInput<S>,
): DefaultSchemaField<S>;
export function schemaField(schema: StandardSchemaV1, ...defaults: [defaultValue?: unknown]): SchemaField {
  const target: SchemaField = { "~field": true, checks: [], schema };
  return defaults.length > 0 ? Object.assign(target, { defaultValue: defaults[0] }) : target;
}

/**
 * Runs the field's schema on `value` and returns its result as the schema made
 * it: the output, or the issues with paths relative to the field. The result is
 * a promise only when the schema returned one, so check before awaiting it.
 * What the schema throws or rejects with reaches the caller.
 *
 * Only the schema runs. The checks that `validate` added are for `checkField`.
 */
export function parseField<F extends SchemaField>(
  field: F,
  value: FieldInput<F>,
): StandardSchemaV1.Result<FieldOutput<F>> | Promise<StandardSchemaV1.Result<FieldOutput<F>>> {
  return field.schema["~standard"].validate(value);
}
