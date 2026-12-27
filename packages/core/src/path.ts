import type { ChildValue, KeysOf, ShapeOf } from "./value.js";

/** One step in a path: an object key or an array index. */
export type PathSegment = string | number;

/** A path into a form value, as segments. */
export type Path = readonly PathSegment[];

/** How many segments a field name can have. */
export type PathMaxDepth = 8;

/**
 * The dotted names of the fields in a value of type `V`, such as
 * `"address.city"`. A name goes through plain objects only: it has no array
 * indexes, and it stops at an array, so the array field itself has a name
 * but its items don't. A name has at most `PathMaxDepth` segments.
 */
export type FieldPath<V> = PathsOf<V, []>;

/** The names of `FieldPath<V>` at depth `D["length"]` and below. */
type PathsOf<V, D extends readonly unknown[]> = D["length"] extends PathMaxDepth
  ? never
  : {
      [K in KeysOf<V>]: `${K}` | (ShapeOf<ChildValue<V, K>> extends "object" ? `${K}.${PathsOf<ChildValue<V, K>, [...D, 0]>}` : never);
    }[KeysOf<V>];
