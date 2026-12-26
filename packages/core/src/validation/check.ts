import type { FormError } from "../errors.js";
import type { Field, FieldInput } from "../fields/field.js";

/**
 * What went wrong in one check. `source` tells an error the check returned
 * from a value it threw, which is kept as it was even when it is undefined.
 */
export type CheckFailure =
  | { readonly source: "returned"; readonly error: FormError }
  | { readonly source: "thrown"; readonly cause: unknown };

/** Field declarations by top-level field name. */
export type FieldRecord = Readonly<Record<string, Field<unknown>>>;

/** The value each field of `S` holds while it is edited. */
export type FieldInputs<S extends FieldRecord> = { readonly [K in keyof S]: FieldInput<S[K]> };

/**
 * Runs every check of `field` on `value`, in order. As in 0.2, neither an
 * error nor a throw stops the checks after it. An empty list means it passed.
 */
export function checkField<F extends Field<unknown>>(field: F, value: FieldInput<F>): readonly CheckFailure[] {
  const failures: CheckFailure[] = [];
  for (const check of field.checks) {
    try {
      // Each check takes the field's input, which `checks` can't say.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const result = check(value as never) ?? [];
      // `concat` takes one error or a list of them.
      for (const error of ([] as readonly FormError[]).concat(result)) failures.push({ source: "returned", error });
    } catch (cause) {
      failures.push({ source: "thrown", cause });
    }
  }
  return failures;
}

/**
 * Checks the fields named in `keys`, or all of them without it, as submit
 * does. Fields run in the order `fields` declares them, once each.
 *
 * The result has an entry for every field in scope. An empty list says to
 * clear that field's earlier errors. A field without an entry wasn't checked,
 * so its errors stay.
 */
export function checkFields<S extends FieldRecord, K extends keyof S & string>(
  fields: S,
  values: FieldInputs<S>,
  keys: readonly K[],
): ReadonlyMap<K, readonly CheckFailure[]>;
export function checkFields<S extends FieldRecord>(
  fields: S,
  values: FieldInputs<S>,
  keys?: readonly (keyof S & string)[],
): ReadonlyMap<keyof S & string, readonly CheckFailure[]>;
export function checkFields<S extends FieldRecord, K extends keyof S & string = keyof S & string>(
  fields: S,
  values: FieldInputs<S>,
  keys?: readonly K[],
): ReadonlyMap<K, readonly CheckFailure[]> {
  const results = new Map<K, readonly CheckFailure[]>();
  // `Object.entries` forgets the keys of `S`, and `includes` leaves only those in `K`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  for (const [key, field] of Object.entries(fields) as [K, S[K]][]) {
    if (!keys || keys.includes(key)) results.set(key, checkField(field, values[key]));
  }
  return results;
}
