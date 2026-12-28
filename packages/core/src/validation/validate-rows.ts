import type { FormError } from "../errors.js";
import { type CheckedField, validate, type Field } from "../fields/field.js";
import { hasOwn, own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { PathMaxDepth } from "../path.js";
import type { ValidatorResult } from "../validator.js";
import type { ChildValue, ItemOf, KeysOf, ShapeOf } from "../value.js";

/** The paths to everything inside `V`. `Depth` ends the recursion for a type that contains itself. */
type Inside<V, Depth extends readonly unknown[]> = Depth["length"] extends PathMaxDepth
  ? never
  : ShapeOf<V> extends "array"
    ? readonly [index: number, ...rest: readonly [] | Inside<ItemOf<V>, [...Depth, 0]>]
    : ShapeOf<V> extends "object"
      ? { [K in KeysOf<V>]: readonly [name: K, ...rest: readonly [] | Inside<ChildValue<V, K>, [...Depth, 0]>] }[KeysOf<V>]
      : never;

/**
 * Where an error of an array check goes: `[1]` for a row, `[1, "email"]` for a
 * field in it, and on through groups and nested rows. An index is the row's
 * place in the array the check got. As for `FieldPath`, it has a limited length.
 */
export type RowPath<Row> = Inside<readonly Row[], []>;

/** An error for one row of an array, or for a field in it. */
export interface RowError<Row> extends FormError {
  readonly path: RowPath<Row>;
}

/** Throws for an index without a row, which would put the error on a field that isn't there. */
function assertRows(rows: unknown, path: readonly PropertyKey[]): void {
  let held = rows;
  for (const segment of path) {
    if (typeof held !== "object" || held === null) return;
    if (Array.isArray(held) && !hasOwn(held, String(segment))) {
      throw misuse(`A row check returned the path "${path.map(String).join(".")}", but there is no row ${String(segment)}.`);
    }
    held = own(held, String(segment));
  }
}

/**
 * Makes the step that adds a check of a whole `each` array whose errors go on
 * single rows, such as one that finds duplicates. Give it the type of what the
 * check reads of a row. Only those fields can get an error.
 *
 * It also infers that type from an annotated parameter. The names in a path
 * then need `as const`, since TypeScript would widen them to `string`.
 *
 * The check runs once, in order with the array's other checks and before those
 * in the rows. Each error becomes an issue with the array's path in front of
 * its own. Use `validate` for an error about the array itself.
 *
 * An issue on the form follows its row and goes away with it. What the check
 * says about the other rows stays until the next validation, which
 * `fieldTiming` runs on every edit after the first check.
 * If the array changes while a submit still validates, even by a move alone,
 * that submit drops these issues, since the check read every row.
 *
 * An index without a row makes the check throw. That is a failure and not an
 * issue, and the check's other errors are lost.
 *
 * ```ts
 * const uniqueEmails = validateRows<{ email: string }>((rows) =>
 *   rows.flatMap(({ email }, index) =>
 *     rows.some((other, at) => at !== index && other.email === email)
 *       ? [{ message: "Already in the list", path: [index, "email"] }]
 *       : []));
 * const members = field(each(member, { keyOf: (row) => row.id }), uniqueEmails);
 * ```
 */
export function validateRows<Row extends object>(
  check: (rows: Row[]) => ValidatorResult<RowError<NoInfer<Row>>>,
): <F extends Field<Row[]> & { readonly "~each": true }>(field: F) => F & CheckedField {
  const addressed = (rows: Row[]) => {
    const result = check(rows);
    // `concat` takes one error or a list of them.
    for (const { path } of ([] as readonly RowError<Row>[]).concat(result ?? [])) assertRows(rows, path);
    return result;
  };
  // A function of its own, so the mark that `checkField` looks for doesn't end up on the caller's.
  return validate(Object.assign(addressed, { "~rows": true }));
}
