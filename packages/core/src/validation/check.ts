import type { FormError } from "../errors.js";
import type { Field, FieldInput } from "../fields/field.js";

/**
 * What went wrong in one check. `source` tells an error the check returned
 * from a value it threw, which is kept as it was even when it is undefined.
 * `inside` is where in the field's value an error from `validateRows` goes.
 */
export type CheckFailure =
  | { readonly source: "returned"; readonly error: FormError; readonly inside?: readonly PropertyKey[] }
  | { readonly source: "thrown"; readonly cause: unknown };

/** Field declarations by top-level field name. */
export type FieldRecord = Readonly<Record<string, Field<unknown>>>;

/** Refuses a field with a `validateAsync` step, whose check a synchronous run would skip. */
export type SyncField = Field<unknown> & { readonly "~async"?: never };

/** Field declarations by top-level field name, for checks that can't wait. */
export type SyncFieldRecord = Readonly<Record<string, SyncField>>;

/** The value each field of `S` holds while it is edited. */
export type FieldInputs<S extends FieldRecord> = { readonly [K in keyof S]: FieldInput<S[K]> };

/** A field with checks that also read other top-level fields. `Values` has their names and types. */
export interface ReadingField<Values> {
  /** Only a type. The reads of two steps add up when they intersect. */
  readonly "~reads"?: Values;
}

/**
 * The values the checks of `F` read besides their own, or `unknown` when they
 * read none. For a union of fields, the values that suit every member.
 */
// Inferring from a parameter gives the intersection of the members.
export type FieldReads<F> = (
  F extends ReadingField<infer Values> ? ("~reads" extends keyof F ? (values: Values) => void : never) : never
) extends (values: infer Values) => void
  ? Values
  : unknown;

/** Optional only for a field that reads nothing but its own value. */
type ReadArgs<Reads> = unknown extends Reads ? [values?: unknown] : [values: Reads];

/**
 * Runs the checks of `field` on `value`, in order, up to the first one that
 * returns errors or throws. The result has all the errors of that check. An
 * empty list means every check passed.
 *
 * `values` goes only to the checks marked with `~reads`. Another check may
 * have an optional second parameter of its own.
 */
export function checkField<F extends SyncField>(
  field: F,
  value: FieldInput<F>,
  ...[values]: ReadArgs<FieldReads<F>>
): readonly CheckFailure[] {
  const failures: CheckFailure[] = [];
  for (const check of field.checks) {
    try {
      // Each check takes the field's input, which `checks` can't say.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const run = check as (value: unknown, values?: unknown) => ReturnType<typeof check>;
      const result = ("~reads" in check ? run(value, values) : run(value)) ?? [];
      // `concat` takes one error or a list of them.
      for (const error of ([] as readonly (FormError & { readonly path?: readonly PropertyKey[] })[]).concat(result)) {
        // Another check may have a `path` in an error type of its own.
        failures.push({ source: "returned", error, ...("~rows" in check && { inside: error.path }) });
      }
    } catch (cause) {
      return [{ source: "thrown", cause }];
    }
    if (failures.length > 0) break;
  }
  return failures;
}

/**
 * Checks the fields named in `keys`, or all of them without it, as submit
 * does. Fields run in the order `fields` declares them, once each.
 *
 * A check that reads other fields gets `values`, whatever is in `keys`.
 *
 * The result has an entry for every field in scope. An empty list says to
 * clear that field's earlier errors. A field without an entry wasn't checked,
 * so its errors stay.
 */
export function checkFields<S extends SyncFieldRecord, K extends keyof S & string>(
  fields: S,
  values: FieldInputs<S> & FieldReads<S[keyof S]>,
  keys: readonly K[],
): ReadonlyMap<K, readonly CheckFailure[]>;
export function checkFields<S extends SyncFieldRecord>(
  fields: S,
  values: FieldInputs<S> & FieldReads<S[keyof S]>,
  keys?: readonly (keyof S & string)[],
): ReadonlyMap<keyof S & string, readonly CheckFailure[]>;
export function checkFields<S extends SyncFieldRecord, K extends keyof S & string = keyof S & string>(
  fields: S,
  values: FieldInputs<S> & FieldReads<S[keyof S]>,
  keys?: readonly K[],
): ReadonlyMap<K, readonly CheckFailure[]> {
  const results = new Map<K, readonly CheckFailure[]>();
  // `Object.entries` forgets the keys of `S`, and `includes` leaves only those in `K`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  for (const [key, field] of Object.entries(fields) as [K, S[K]][]) {
    if (!keys || keys.includes(key)) results.set(key, checkField<Field<unknown>>(field, values[key], values));
  }
  return results;
}
