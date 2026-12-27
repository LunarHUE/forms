import type { MergeArray } from "../features/rebase-plan.js";
import { equalValues, sameEntries } from "../internal/equality.js";
import type { Path } from "../path.js";
import type { RowSides } from "./baseline-rows.js";
import { indexOfRow as at, type Row, type RowKey } from "./rows.js";

type Items = readonly unknown[];

/** The items of one array on each side of a rebase. */
export interface ItemSides {
  readonly baseline: Items;
  readonly current: Items;
  readonly incoming: Items;
}

const sides = ["baseline", "current", "incoming"] as const;

const itemOf = (items: Items, rows: readonly Row[], row: Row): unknown => items[at(rows, row)];

/** True when each key stands for one row and each row has one key, on all sides together. An empty key is a missing one. */
function hasClearKeys(items: ItemSides, rows: RowSides, keyOf: (item: never) => RowKey): boolean {
  const [rowOf, keyFor] = [new Map<unknown, Row>(), new Map<Row, unknown>()];
  return sides.every((side) =>
    rows[side].every((row, index) => {
      // The rows are those of the items. A server can leave out the key that the type promises.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const key: unknown = keyOf(items[side][index] as never);
      if (key === undefined || key === null || key === "" || Number.isNaN(key)) return false;
      if ((rowOf.get(key) ?? row) !== row || (keyFor.has(row) && keyFor.get(row) !== key)) return false;
      rowOf.set(key, row);
      keyFor.set(row, key);
      return true;
    }),
  );
}

/**
 * All rows of the current and the incoming array, in an order that agrees with
 * all three sides. Undefined when a side moved a row, or when nothing tells
 * which of two rows comes first. That is so when the user added or edited one
 * and the server put another between the same two rows.
 */
function mergedOrder(items: ItemSides, { baseline, current, incoming }: RowSides): readonly Row[] | undefined {
  const known = (row: Row) => at(baseline, row) >= 0;
  const isEdited = (row: Row) => !equalValues(itemOf(items.current, current, row), itemOf(items.baseline, baseline, row));

  const shared = current.filter((row) => at(incoming, row) >= 0);
  if (!sameEntries(shared, incoming.filter((row) => at(current, row) >= 0))) return undefined;

  const order: Row[] = [];
  let [mineFrom, theirsFrom] = [0, 0];
  // The rows between two shared ones are on one side only.
  for (const next of [...shared, undefined]) {
    const mine = current.slice(mineFrom, next && at(current, next));
    const theirs = incoming.slice(theirsFrom, next && at(incoming, next));
    if (mine.some((row) => !known(row) || isEdited(row)) && theirs.some((row) => !known(row))) return undefined;
    let taken = 0;
    for (const row of mine) {
      // What the baseline had before it stays before it.
      for (let index = theirs.length - 1; known(row) && index >= taken; index--) {
        const other = theirs[index];
        if (!other || !known(other) || at(baseline, other) > at(baseline, row)) continue;
        order.push(...theirs.slice(taken, index + 1));
        taken = index + 1;
      }
      order.push(row);
    }
    order.push(...theirs.slice(taken));
    if (!next) break;
    order.push(next);
    [mineFrom, theirsFrom] = [at(current, next) + 1, at(incoming, next) + 1];
  }
  const inBaselineOrder = new Set(order);
  return sameEntries(order.filter(known), baseline.filter((row) => inBaselineOrder.has(row))) ? order : undefined;
}

/**
 * Merges arrays row by row. `rowsAt` returns the rows of the array at a path,
 * and `onMerge` gets each array this made, inner ones first, with its rows.
 *
 * Arrays with the same rows in the same order merge with or without `keyOf`.
 * With it, rows can also be added or removed on either side. An item that a
 * side doesn't have is undefined there, and one that is decided to be
 * undefined goes away. Any other array is one conflict.
 */
export const mergeRows =
  (
    rowsAt: (path: Path, items: ItemSides) => RowSides | undefined,
    onMerge?: (path: Path, items: Items, rows: readonly Row[]) => void,
  ): MergeArray =>
  (path, current, baseline, incoming, visit) => {
    const items: ItemSides = { baseline, current, incoming };
    const rows = rowsAt(path, items);
    // Rows of another version of an array would pair the wrong items.
    if (!rows || sides.some((side) => rows[side].length !== items[side].length)) return undefined;
    const aligned = sameEntries(rows.current, rows.baseline) && sameEntries(rows.current, rows.incoming);
    const order = aligned ? rows.current : rows.keyOf && hasClearKeys(items, rows, rows.keyOf) ? mergedOrder(items, rows) : undefined;
    if (!order) return undefined;

    const [merged, kept]: [unknown[], Row[]] = [[], []];
    for (const row of order) {
      const item = visit(
        [...path, row.id],
        itemOf(current, rows.current, row),
        itemOf(baseline, rows.baseline, row),
        itemOf(incoming, rows.incoming, row),
      );
      if (item === undefined) continue;
      merged.push(item);
      kept.push(row);
    }
    if (sameEntries(merged, current)) return current;
    onMerge?.(path, merged, sameEntries(kept, rows.current) ? rows.current : kept);
    return merged;
  };
