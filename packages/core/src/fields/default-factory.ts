import type { Field, FieldInput } from "./field.js";

/** What `defaultFactory` adds to a field. */
export interface DefaultFactory<Input> {
  /** Makes the default of one use of the field in one form instance. */
  readonly createDefault: () => Input;
}

/**
 * Makes the step that gives a field a new default for every form instance. Use
 * it for an array, an object or a date, since a plain default is one value that
 * every instance shares.
 *
 * `fieldsetDefaults` calls `make` once for each place that names the field,
 * each time it runs. It doesn't call it when the form supplies a value, even
 * undefined. Declaring the field and adding steps never call it.
 *
 * The factory replaces the field's own default, whichever came first, and a
 * later factory replaces an earlier one. `defaultValue` stays on the field but
 * nothing reads it.
 *
 * `make` returns the field's input, so write the step inside `field`, after
 * what declares that input. Annotate the return type when the input has a
 * union of literals, since TypeScript widens `"user"` to a string here.
 *
 * ```ts
 * const address = field(
 *   schemaField(addressSchema),
 *   defaultFactory(() => ({ street: "", city: "" })),
 *   validate(deliverable),
 * );
 * ```
 */
// `Field<never>` is for a step made outside `field`. Without a field to infer
// from, every factory is then a type error instead of a field of unknown.
export function defaultFactory<F extends Field<unknown> = Field<never>>(
  // Without `NoInfer`, a generic schema's input is matched to `F` and the field's type is lost.
  make: () => NoInfer<FieldInput<F>>,
): (field: F) => F & DefaultFactory<FieldInput<F>> {
  return (target) => ({ ...target, createDefault: make });
}
