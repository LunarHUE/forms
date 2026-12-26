import type { DefaultField } from "./field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "./fieldset.js";

/** An array field whose rows all have the fields of `row`. It is edited as an array of their inputs and submits their outputs. */
export interface EachField<T extends Fieldset = Fieldset> extends DefaultField<FieldsetInput<T>[], FieldsetOutput<T>[]> {
  /** Tells the rows' declaration from metadata that a step named `row`. */
  readonly "~each": true;
  /** The row's fields as they were given. `fieldsetDefaults(members.row)` makes the values of a new row. */
  readonly row: T;
  // A method, so that a step for any `EachField` takes one with a narrower row.
  /** The option of the same name. There is no such key without one. */
  keyOf?(this: void, row: FieldsetInput<T>): string | number;
}

export interface EachOptions<T extends Fieldset> {
  /**
   * Tells which row is which when the whole array is replaced. Return a value
   * that is unique in the array and that the user can't edit, such as a record id.
   */
  readonly keyOf?: ((row: FieldsetInput<T>) => string | number) | undefined;
}

/**
 * Declares an array of rows from the fields of one row. The result is a field,
 * so it goes anywhere in a fieldset, another `each` included, and takes steps
 * through `field`. Its checks get the whole array.
 *
 * The array starts empty, so a row field without a default doesn't make the
 * form ask for one. Rows given as `defaultValues` must be complete. Every form
 * shares the empty array. It is frozen, so changing it in place throws.
 *
 * This only declares the rows. `validateFieldset` runs the checks and schemas
 * inside `row`. If rows move during validation, `mountFields` uses `keyOf`
 * to match issues to their current rows. `withRows` gives a form of the
 * standalone `define` the rows themselves.
 *
 * ```ts
 * const member = { id: field(""), email: field("", validate(required)), role: field(validate(knownRole)) };
 * const members = each(member, { keyOf: (row) => row.id });
 *
 * const define = pipe(defineForm, withFields);
 * const team = define({ fields: { name: field(""), members: field(members, validate(notEmpty)) } });
 * const row = fieldsetDefaults(members.row, { id: newId(), role: "user" });
 * ```
 */
export function each<T extends Fieldset>(rowFields: T, options: EachOptions<NoInfer<T>> = {}): EachField<T> {
  const defaultValue: FieldsetInput<T>[] = [];
  // A getter that made a new array would turn into one shared array when a step spreads the field.
  Object.freeze(defaultValue);
  const { keyOf } = options;
  return { "~field": true, "~each": true, checks: [], defaultValue, row: rowFields, ...(keyOf && { keyOf }) };
}
