import { rowReconciler, type RowReconciler } from "../validation/reconcile-rows.js";
import type { DefaultField, UncheckedField } from "./field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "./fieldset.js";

/** An array field whose rows all have the fields of `row`. It is edited as an array of their inputs and submits their outputs. */
export interface EachField<T extends Fieldset = Fieldset> extends DefaultField<FieldsetInput<T>[], FieldsetOutput<T>[]> {
  /** Tells the rows' declaration from metadata that a step named `row`. */
  readonly "~each": true;
  /** Internal: moves validation issues with the rows. It is on the field so that a form without `each` doesn't ship it. */
  readonly "~reconcile": RowReconciler;
  /** The fields of each row. Pass a complete item to `rows.insert(index, item)`. */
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
 * This only declares the rows. `withRows` gives a form of the standalone
 * `define` the rows themselves. `withValidation` after it runs the checks and
 * schemas inside `row`. If rows move during validation, it uses `keyOf` to
 * match issues to their current rows.
 *
 * ```ts
 * const member = { id: field(""), email: field("", validate(required)), role: field(validate(knownRole)) };
 * const members = each(member, { keyOf: (row) => row.id });
 *
 * const defineTeam = pipe(define, withFields, withRows, withValidation);
 * const team = defineTeam({ fields: { name: field(""), members: field(members, validate(notEmpty)) } });
 * ```
 */
export function each<T extends Fieldset>(rowFields: T, options: EachOptions<NoInfer<T>> = {}): EachField<T> & UncheckedField {
  const defaultValue: FieldsetInput<T>[] = [];
  // A getter that made a new array would turn into one shared array when a step spreads the field.
  Object.freeze(defaultValue);
  const { keyOf } = options;
  return { "~field": true, "~each": true, "~reconcile": rowReconciler, checks: [], defaultValue, row: rowFields, ...(keyOf && { keyOf }) };
}
