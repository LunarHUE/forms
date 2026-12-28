import { compareRows, createBaselineRows, type RowTree } from "../fields/baseline-rows.js";
import { mergeRows } from "../fields/merge-rows.js";
import { indexOfRow, type Row, type RowList } from "../fields/rows.js";
import { sameEntries, valueAt } from "../internal/equality.js";
import type { FormState } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import { misuse } from "../misuse.js";
import type { Path } from "../path.js";
import { followed } from "../validation/follow-rows.js";
import type { RebaseRows } from "./rebase.js";

type RowsState = FormState<Record<string, unknown[]>, unknown>;

/**
 * Merges the rows of `each` fields in a rebase. Give it to the step of a form
 * that has `withRows`: `withRebase(rebaseRows)` or `withStoreRebase(store, { rows: rebaseRows })`.
 * A form without rows doesn't bundle it.
 */
export const rebaseRows: RebaseRows = (form, onCleanup) => {
  const rowsOf = form.rows;
  if (!rowsOf) throw misuse("`rebaseRows` is for a form with `withRows`. Leave it out of this form's rebase step.");

  /** Forgets the arrays that a rebase made, unless the form has them. */
  const undos: (() => void)[] = [];
  // Now, since rows without `keyOf` can't be matched after an edit.
  for (const key of Object.keys(form.get().values)) {
    const tree = rowsOf(key);
    if (!tree) continue;
    // Only an `each` field has rows, and its value is an array.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    onCleanup(createBaselineRows(form as unknown as RowsState, key, tree["~tracker"], tree.rows).dispose);
  }
  // From here on a rollback of the form forgets them.
  onCleanup(form.beforeWrite((_next, _previous, undo) => { undo?.push(...undos.splice(0)); }));

  const rowsById = memo(new WeakMap<readonly Row[], ReadonlyMap<string, Row>>(), (rows) => new Map(rows.map((row) => [row.id, row])));

  /** The rows of the current array at `path`, which has row ids. Undefined when it isn't an `each` field directly in the form or in a row. */
  const treeAt = ([key, ...rest]: Path): RowTree | undefined => {
    let tree = rowsOf(String(key));
    for (let at = 0; tree && at < rest.length; at += 2) {
      const [id, name] = [rest[at], rest[at + 1]];
      const row = rowsById(tree["~tracker"].get().rows).get(String(id));
      tree = row && name !== undefined ? tree.rows(row, String(name)) : undefined;
    }
    return tree;
  };

  return {
    follow(error, path, before, after) {
      const [ids, to] = [[...path], [...path]];
      let inside: (key: string) => RowTree | undefined = rowsOf;
      for (let at = 0; at + 1 < path.length; at += 2) {
        const [name, index] = [String(path[at]), Number(path[at + 1])];
        const tracker = inside(name);
        const [from, next] = [before, after].map((item) => tracker?.["~tracker"].listOf(valueAt(item, name)));
        const row = from?.rows[index];
        if (!tracker || !from || !row) break;
        ids[at + 1] = row.id;
        const now = next ? indexOfRow(next.rows, row) : -1;
        if (!next || now < 0) break;
        to[at + 1] = now;
        [before, after] = [from.items[index], next.items[now]];
        inside = (inner) => tracker.rows(row, inner);
      }
      if (typeof error !== "object" || !error || sameEntries(to, path)) return [ids, error];
      const copy = { ...error, path: to };
      // The handles of rows know their errors by this.
      if (followed.has(error)) followed.add(copy);
      return [ids, copy];
    },
    start() {
      const merged: { readonly tree: RowTree; readonly list: RowList<unknown> }[] = [];
      return {
        mergeArray: mergeRows(
          (path, items) => {
            const tracker = treeAt(path)?.["~tracker"];
            const [old, now] = [tracker?.listOf(items.baseline), tracker?.listOf(items.current)];
            return tracker && old && now && compareRows(tracker, old, now, items.incoming);
          },
          (path, items, rows) => {
            const tree = treeAt(path);
            if (tree) merged.push({ tree, list: { items, rows } });
          },
        ),
        commit(write) {
          try {
            // Before the write, which would match the rows by key and give new ones to those that came back or arrived.
            for (const { tree: { "~tracker": { track, replace } }, list: { items, rows } } of merged) {
              // The copy makes it check the keys, which a resolved value can repeat.
              track(items, undos, replace({ items: [...items], rows }, items));
            }
            write();
          } finally {
            for (const undo of undos.splice(0)) undo();
          }
        },
      };
    },
  };
};
