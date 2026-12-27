import { hasOwn, own } from "../internal/equality.js";
import { createRowFinder } from "../internal/find-row.js";
import type { FieldsetPath } from "./fieldset.js";

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** What `fields` declares at `path`, which goes through a row by its index. */
export function nodeAt(fields: object, path: FieldsetPath): unknown {
  let node: unknown = fields;
  for (const segment of path) {
    if (!isObject(node)) return undefined;
    node = own(node, "~each") === true ? own(node, "row") : own(node, String(segment));
  }
  return node;
}

/**
 * `path` with the indexes of rows from segment `at` on as they are in `after`,
 * or undefined when one of those rows is gone or its key repeats. `node`
 * declares `before` and `after`, the values that segment `at` is read from.
 *
 * For arrays whose rows nobody tracks, which are those in a group. Without
 * `keyOf` a row is its object, and a new object in its place is the same row
 * after an edit.
 */
export function followNested(
  node: unknown,
  path: FieldsetPath,
  at: number,
  before: unknown,
  after: unknown,
  find = createRowFinder(),
): FieldsetPath | undefined {
  const segment = path[at];
  // An unchanged part has all its rows where they were.
  if (segment === undefined || Object.is(before, after) || !isObject(node) || !isObject(before) || !isObject(after)) return path;
  if (own(node, "~each") === true) {
    // An issue can also name a row that isn't there.
    if (typeof segment !== "number" || !Array.isArray(before) || !Array.isArray(after) || !hasOwn(before, segment)) return path;
    const keyOf = own(node, "keyOf");
    let to = find(before, after, segment, keyOf);
    if (to === -1 && !keyOf && segment < after.length && find(after, before, segment, undefined) === -1) to = segment;
    if (to === undefined || to < 0) return undefined;
    const moved = to === segment ? path : [...path.slice(0, at), to, ...path.slice(at + 1)];
    return followNested(own(node, "row"), moved, at + 1, before[segment], after[to], find);
  }
  // The rest of a path into any other field is about its value, which has no rows.
  if (own(node, "~field") === true) return path;
  const name = String(segment);
  return followNested(own(node, name), path, at + 1, own(before, name), own(after, name), find);
}
