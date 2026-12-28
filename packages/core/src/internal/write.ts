import type { Many } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import { isPlainObject, sameEntries } from "./equality.js";

const isList = <E>(errors: Many<E>): errors is readonly E[] => Array.isArray(errors);

/** One error or a list of them, as a list. */
export const errorList = <E>(errors: Many<E>): readonly E[] => (isList(errors) ? errors : [errors]);

// A function argument to `setValue` is an updater. A function-typed value is written through one.
const isUpdater = (value: unknown): value is (previous: unknown) => unknown => typeof value === "function";

/**
 * What `setValue(value, options)` leaves in a field that has `previous`. A
 * plain object merges one level deep into a plain object or a missing value,
 * and gives back `previous` itself when that changes nothing.
 */
export function written(previous: unknown, value: unknown, options?: WriteOptions & { readonly replace?: boolean }): unknown {
  const next = isUpdater(value) ? value(previous) : value;
  const base = previous ?? {};
  if (options?.replace === true || !isPlainObject(next) || !isPlainObject(base)) return next;
  const merged = { ...base, ...next };
  if (base === previous && sameEntries(merged, base)) return base;
  // The spread gave it one even when the old value has none.
  const proto: object | null = Object.getPrototypeOf(base);
  return Object.setPrototypeOf(merged, proto);
}
