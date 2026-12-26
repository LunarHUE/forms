import type { FieldsetError } from "../define/with-output.js";
import type { Fieldset } from "../fields/fieldset.js";
import { hasOwn, own } from "../internal/equality.js";
import type { FieldsetIssue, FieldsetPath } from "./fieldset.js";

/** The error a form from `mountFields` shows for an issue, whether a submit or a timing found it. */
export const toError = (found: FieldsetIssue): FieldsetError =>
  found.source === "schema" ? { message: found.issue.message, path: found.path } : { ...found.error, path: found.path };

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/** Where the row at `index` of `before` is in `after`, or undefined when that isn't certain. */
function findRow(before: readonly unknown[], after: readonly unknown[], index: number, keyOf: unknown): number | undefined {
  const row = before[index];
  // The very same row at the same index, so the issue is still true even if the array holds it twice.
  if (Object.is(row, after[index])) return index;
  // Without `keyOf` only the row object itself tells an edited row from another one.
  const identify = (item: unknown): unknown => (typeof keyOf === "function" ? keyOf(item) : item);
  const id = identify(row);
  const find = (rows: readonly unknown[]) => rows.flatMap((item, at) => (isObject(item) && identify(item) === id ? [at] : []));
  const [at, ...others] = find(after);
  return others.length === 0 && find(before).length === 1 ? at : undefined;
}

/**
 * The path in `after` of an issue found in `before`, or undefined when an edit
 * may have made it stale. It follows a row to its new index. An issue about a
 * whole field, an array included, needs that field's value to be the same.
 */
export function currentPath(fields: Fieldset, { source, path }: FieldsetIssue, before: unknown, after: unknown): FieldsetPath | undefined {
  const current = [...path];
  let group: unknown = fields;
  for (let at = 0; at < path.length; at++) {
    const key = String(path[at]);
    if (!isObject(group) || !isObject(before) || !isObject(after)) return undefined;
    const node = own(group, key);
    if (!isObject(node)) return undefined;
    const [was, is] = [own(before, key), own(after, key)];
    if (own(node, "~field") === true) {
      // A schema on the array itself may report a path into a row, but it read the whole array.
      const inRow = own(node, "~each") === true && at + 1 < path.length && !(source === "schema" && hasOwn(node, "schema"));
      // A field's checks read the fields it names. So does `validateWhen`, which also covers the rows.
      if ((!inRow && source === "returned") || hasOwn(node, "~validateWhen")) {
        const names = Object.keys(own(node, "~dependsOn") ?? {});
        const [old, now] = [before, after];
        if (names.some((name) => !Object.is(own(old, name), own(now, name)))) return undefined;
      }
      if (!inRow) return Object.is(was, is) ? current : undefined;
      if (!Array.isArray(was) || !Array.isArray(is)) return undefined;
      at++;
      const index = Number(path[at]);
      const next = findRow(was, is, index, own(node, "keyOf"));
      if (next === undefined) return undefined;
      current[at] = next;
      [group, before, after] = [own(node, "row"), was[index], is[next]];
    } else {
      [group, before, after] = [node, was, is];
    }
  }
  return undefined;
}
