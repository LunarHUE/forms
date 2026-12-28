import type { FormError } from "../errors.js";
import { pathOf, type Snapshot, userErrorsAt } from "../fields/scoped-handle.js";
import { hasOwn, own, sameEntries, valueAt } from "../internal/equality.js";
import type { findRow } from "../internal/find-row.js";
import type { FieldsetPath } from "./fieldset.js";

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** The tracked rows of the `each` fields in one item, by name. `withRows` has them for the form's values and for each row. */
export type RowsIn = (this: void, name: string) => FollowedRows | undefined;

/** One tracked array, which knows its rows in every value it has had. */
export interface FollowedRows {
  /**
   * The index in `after` of the row at `index` of `before`, or -1, and the rows inside that row.
   * Undefined when it doesn't know both arrays, so the items themselves have to tell.
   */
  readonly "~follow": (this: void, before: readonly unknown[], after: readonly unknown[], index: number) => readonly [number, RowsIn] | undefined;
}

/** Why a path can't be followed. As in `UnappliedRowErrors`. */
type Lost = "removed" | "ambiguous" | "unknown";

/**
 * Finds in `after` what `path` leads to in `before`, and returns `path` with the
 * row indexes it has there. `node` declares both values. A string index counts
 * as a row's too, and comes back as a number.
 *
 * A tracked array in `rows` tells where its rows went. Any other array is
 * matched through `find`, by its `keyOf` or else by the row objects.
 *
 * Without `loose`, every segment has to name a declared field or a row that
 * `before` has. With it, the path is kept from the first segment that doesn't,
 * and from a part that is the same value on both sides. A row without `keyOf`
 * whose object was replaced where it is counts as edited then.
 *
 * The one walk for validation issues, rejected errors and the errors of row
 * handles, so a form with all three ships it once.
 */
export function follow(node: unknown, path: FieldsetPath, before: unknown, after: unknown, find: typeof findRow, loose?: boolean, rows?: RowsIn): (string | number)[] | Lost {
  // A symbol names no field, so it is found nowhere and stays as it is.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const out = [...path] as (string | number)[];
  let tracked: FollowedRows | undefined;
  for (let at = 0; at < out.length; at++) {
    if (loose && Object.is(before, after)) break;
    const name = String(out[at]);
    if (!isObject(node) || own(node, "~field") !== true) {
      tracked = rows?.(name);
      rows = undefined;
      node = isObject(node) ? own(node, name) : undefined;
      [before, after] = [valueAt(before, name), valueAt(after, name)];
      if (node) continue;
    }
    // A path leads through a group's fields and an array's rows. `length` is an own key too, so look for digits.
    if (!node || own(node, "~each") !== true || !Array.isArray(before) || !/^\d+$/.test(name) || !hasOwn(before, name) || (loose && !Array.isArray(after))) {
      if (loose) break;
      return "unknown";
    }
    const [index, keyOf] = [Number(name), own(node, "keyOf")];
    const list: readonly unknown[] = Array.isArray(after) ? after : [];
    const known = tracked?.["~follow"](before, list, index);
    let to = known ? known[0] : find(before, list, index, keyOf);
    // A new object in its place is the same row after an edit.
    if (!known && loose && to === -1 && !keyOf && index < list.length && find(list, before, index, undefined) === -1) to = index;
    if (to === undefined) return "ambiguous";
    // Without `keyOf` an edited row looks the same as a removed one.
    if (to < 0) return keyOf ? "removed" : "ambiguous";
    out[at] = to;
    [node, before, after, rows, tracked] = [own(node, "row"), before[index], list[to], known?.[1], undefined];
  }
  return out;
}

/**
 * The errors that still hold after a write that made `after` of `before`, each
 * with its current path. One whose row is gone, or can't be told from another,
 * is left out. So is one whose own value changed, when the write was `edited`.
 * Validation issues all follow their paths. For user errors, only the ones
 * in `marks` follow. An edit clears the rest.
 */
export function followErrors<E extends FormError>(
  errors: readonly E[],
  fields: unknown,
  before: unknown,
  after: unknown,
  find: typeof findRow,
  rows?: RowsIn,
  marks?: WeakSet<object>,
  edited?: boolean,
): readonly E[] {
  return errors.flatMap((error) => {
    if (marks && !marks.has(error)) return edited ? [] : error;
    const path = pathOf(error);
    const to = follow(fields, path, before, after, find, !marks, rows);
    if (typeof to === "string" || (edited && !Object.is(path.reduce(valueAt, before), to.reduce(valueAt, after)))) return [];
    if (sameEntries(to, path)) return error;
    const copy = { ...error, path: to };
    (marks ?? followed).add(copy);
    return copy;
  });
}

/** The user errors that have a path into their field and follow what it leads to. A row's handle and `placeRowErrors` put them there. */
export const followed = /* @__PURE__ */ new WeakSet();

/**
 * Runs `write`, which sets the field at `key`, and keeps the user errors in
 * `marks` that still hold after it, as in `followErrors`. An `edited` write
 * clears the field's other user errors, as for any field. `setErrors` replaces them all.
 */
export function keepFollowed(
  form: { readonly get: (this: void) => Snapshot; readonly run: <T>(this: void, fn: () => T) => T },
  fields: unknown,
  key: string,
  marks: WeakSet<object>,
  find: typeof findRow,
  rows: RowsIn | undefined,
  edited: boolean,
  write: () => void,
  setErrors: (errors: readonly FormError[]) => void,
): void {
  const held = userErrorsAt(form.get(), key);
  if (!held.some((error) => marks.has(error))) {
    write();
    return;
  }
  // One transaction, so nobody sees the new rows with the old paths.
  form.run(() => {
    const { values } = form.get();
    write();
    const after = form.get().values;
    // A write of the same value clears nothing.
    if (after === values) return;
    setErrors(followErrors(held, fields, values, after, find, rows, marks, edited));
  });
}
