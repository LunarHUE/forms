import type { FieldsetError } from "../define/with-output.js";
import type { Fieldset } from "../fields/fieldset.js";
import { hasOwn, own, sameAt } from "../internal/equality.js";
import type { FieldsetIssue, FieldsetPath } from "./fieldset.js";
import type { RowReconciler } from "./reconcile-rows.js";

/** The error a form with field validation shows for an issue, whether a submit or a timing found it. */
export const toError = (found: FieldsetIssue): FieldsetError =>
  found.source === "schema" ? { message: found.issue.message, path: found.path } : { ...found.error, path: found.path };

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/**
 * The path in `after` of an issue found in `before`, or undefined when an edit
 * may have made it stale. It follows a row to its new index. An issue about a
 * whole field, an array included, needs that field's value to be the same. So
 * does one that a check of the whole array put on a row.
 */
export function currentPath(fields: Fieldset, issue: FieldsetIssue, before: unknown, after: unknown): FieldsetPath | undefined {
  const { source, path: full } = issue;
  if (source === "schema" && issue.reads) {
    if (!isObject(before) || !isObject(after)) return undefined;
    const [previous, currentValues] = [before, after];
    return issue.reads.every((key) => sameAt(previous, currentValues, key)) ? full : undefined;
  }
  const current = [...full];
  // The field whose check or schema made the issue.
  const path = (source === "returned" && issue.from) || full;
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
      // `each` sets it, so that a form without rows doesn't ship the lookup.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const next = (own(node, "~reconcile") as RowReconciler).findRow(was, is, index, own(node, "keyOf"));
      if (next === undefined || next < 0) return undefined;
      current[at] = next;
      [group, before, after] = [own(node, "row"), was[index], is[next]];
    } else {
      [group, before, after] = [node, was, is];
    }
  }
  return undefined;
}
