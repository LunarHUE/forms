import type { PathSegment } from "../path.js";

export const hasOwn = (object: object, key: PathSegment): boolean => Object.prototype.hasOwnProperty.call(object, key);

/** The own property `key` of `object`, or undefined. An inherited name such as `constructor` doesn't count. */
export const own = (object: object, key: PathSegment): unknown => (hasOwn(object, key) ? Reflect.get(object, key) : undefined);

/** True when both records are one object, or hold the same value at `key`. */
export const sameAt = (a: object, b: object, key: string): boolean => a === b || Object.is(own(a, key), own(b, key));

/** True when both have the same own keys and `same` holds for each pair of values. Works on arrays too. */
export function sameEntries(a: object, b: object, same: (a: unknown, b: unknown) => boolean = Object.is): boolean {
  if (a === b) return true;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => hasOwn(b, key) && same(Reflect.get(a, key), Reflect.get(b, key)));
}

/** True for two lists with the same items by `Object.is`, such as a field's errors. */
export const sameList = (a: unknown, b: unknown): boolean => Array.isArray(a) && Array.isArray(b) && sameEntries(a, b);

/** True for an object whose prototype is `Object.prototype` or null. An array isn't one. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || !value) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Compares two form values as 0.2 does by default: `Object.is` on primitives,
 * dates by timestamp, arrays in order, plain objects key by key with a missing
 * key equal to undefined, and everything else by reference.
 */
export function equalValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a instanceof Date && b instanceof Date) return Object.is(a.getTime(), b.getTime());
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => equalValues(item, b[index]));
  return isPlainObject(a) && isPlainObject(b) && Object.keys({ ...a, ...b }).every((key) => equalValues(own(a, key), own(b, key)));
}
