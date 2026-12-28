import { type Field, isField } from "../fields/field.js";
import type { Fieldset } from "../fields/fieldset.js";
import { isSchema } from "../fields/schema.js";
import { hasOwn, isPlainObject, own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { formLevel, validateWhole } from "../validation/whole-schema.js";
import { hasDefault, toFields } from "./schema-fields.js";
import type { LooseConfig, LooseReader } from "./schema-step.js";
import type { DeclaredGroups } from "./with-fields.js";
import type { CheckMerge, CheckWhole, Merged, SchemaFieldset, SuggestedFields } from "./with-schema.js";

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
    if (!hasOwn(fields, key)) throw misuse(`The form has no field "${String(key)}". Give it a default in defaultValues or merge, or return its key from defaultOf.`);
    return form.field(key);
  },
});

/** Turns a config with a schema for the whole form into one whose fields all are declared. */
function wholeConfig(schema: StandardSchemaV1, merged: SchemaFieldset, { defaultValues = {}, ...rest }: LooseConfig, { defaultOf, keysOf }: LooseReader) {
  // A spread of what `merge` made would lose the fields beside it, as the types say.
  if (Object.keys(rest.fields ?? {}).length > 1) throw misuse("Add fields in merge(schema, fields), not beside it.");
  const read = defaultOf?.(schema, true);
  // A reader shared with individual fields may only supply scalar defaults.
  const found = isPlainObject(read?.value) ? read.value : {};
  const given = Object.keys(merged);
  // Without `keysOf`, every field in `merge` is the schema's own. The types then allow no other.
  const keys = keysOf?.(schema, given);
  // The types can't see this. A schema that got a field it lacks would drop its value without a word.
  if (keysOf && !keys && given.length > 0) {
    throw misuse(`The reader can't list the keys of the form's schema, so merge can't tell which of ${given.map((key) => `"${key}"`).join(", ")} it adds. Pass keysOf to withSchema.`);
  }
  const part = (extra: boolean) => Object.fromEntries(Object.entries(merged).filter(([key]) => (!!keys && !keys.includes(key)) === extra));
  const fields = part(false);
  const extras = toFields(part(true), defaultOf);
  // Standard Schema can't list a schema's keys, but the types ask for a default of each.
  const names = Object.keys({ ...found, ...fields, ...defaultValues }).filter((key) => !hasOwn(extras, key));
  if (defaultOf && !names.length) throw misuse("The form's schema has no default. Pass defaultValues.");
  refuseOutput(fields, "fields");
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
 * One schema for the whole form, for `fields` after `withSchema`. The form's
 * fields are the keys of the schema's input. The schema runs on all of them, so
 * its refinements run, and `onSubmit` gets what it returns.
 *
 * `fields` replaces some of the schema's fields to give them a default, more
 * checks or rows. They have no schema, since the form's validates them. A field
 * without a default keeps the one that the reader finds in the schema. A name
 * that the schema doesn't have adds a field. The schema doesn't get its value,
 * and its output is added to the schema's own.
 *
 * ```ts
 * const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));
 * const signup = defineForm({
 *   fields: merge(user.refine(samePassword, { path: ["again"], message: "Different" }), {
 *     username: field(debounce(300, validateAsync(free))),
 *     email: field(""),
 *     terms: field(false, validate(accepted)),
 *   }),
 *   onSubmit: (values) => save(values),
 * });
 * ```
 *
 * Adding a field needs a reader with `keysOf`, as `zodReader` and
 * `valibotReader` have, since Standard Schema can't list a schema's keys.
 * Where the reader can't list them, the form throws when it is made. Give
 * `withSchema` a `keysOf` for that schema.
 *
 * A schema whose input type is `unknown`, such as a preprocessed object, needs
 * every field in `fields`. A loose object's form has the keys that the schema
 * names. An optional key is a field that starts from `undefined`. For an exact
 * optional one, which can't hold that, give a value.
 *
 * An issue without a field, such as that of a refinement without a `path`, is
 * in the errors of `form.field("")`.
 */
export function merge<S extends StandardSchemaV1, F extends SchemaFieldset = {}>(
  schema: S & CheckWhole<StandardSchemaV1.InferInput<S>, F>,
  fields?: F & DeclaredGroups<NoInfer<F>, StandardSchemaV1> & CheckMerge<S, NoInfer<F>> & SuggestedFields<NoInfer<S>>,
): Merged<S, F> {
  return { "~merge": (config, reader) => wholeConfig(schema, fields ?? {}, config, reader) };
}
