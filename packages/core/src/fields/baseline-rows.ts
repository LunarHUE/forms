import { own } from "../internal/equality.js";
import type { FormState } from "../internal/form-state.js";
import type { ArrayItem, ArrayKey, ArrayRows } from "./array-rows.js";
import type { Row, RowKey, RowList } from "./rows.js";

/** The rows of one array on each side of a rebase, in item order. An array that has the same rows on all three can be compared row by row. */
export interface RowSides {
  readonly baseline: readonly Row[];
  readonly current: readonly Row[];
  readonly incoming: readonly Row[];
}

/** The rows of the array at one key of the form's baseline. */
export interface BaselineRows<T> {
  /** The baseline's items and their rows. Inside `run` this includes the writes so far. Empty once disposed. */
  get(this: void): RowList<T>;
  /**
   * The rows to compare a new version of the array with. An incoming item has
   * the row of the baseline item with its key, or else of a row the user added
   * with that key. Without `keyOf` it has the baseline's row at its index. Any
   * other item gets a new row, which isn't kept for a later call.
   *
   * Writes nothing. Throws when two incoming items have the same key. Returns
   * undefined once disposed, when nothing tells the rows apart.
   */
  compare(this: void, incoming: readonly T[]): RowSides | undefined;
  /** Lets go of the rows. The array's own rows are disposed on their own. */
  dispose(this: void): void;
}

/**
 * Keeps the rows of the baseline's array at `key` in step with the form, as
 * the same `Row` objects that `rows` has for the current array. So a row the
 * user moved, added or removed can be told from one that changed outside,
 * also without `keyOf`. `rows` is what `createArrayRows` returned for `key`.
 *
 * - An edit leaves the baseline and its rows alone.
 * - After a reset, or a rebase that took the whole incoming array, both have
 *   the current rows.
 * - When the baseline becomes earlier values of the form, the very object, it
 *   has the rows the array had then. `baselineOnSubmit` does that.
 * - When the current array is kept instead, the baseline's rows stay with
 *   their items, matched as in `compare`.
 *
 * A rollback puts the rows back. A new baseline with two items of the same key
 * is refused before anything changes, as any other write is.
 *
 * Call it before the first edit. Later, rows without `keyOf` can't be matched
 * any more, and the baseline gets new ones. Commit a rebase's `values` and
 * `baseline` in one `update` or `run`.
 *
 * ```ts
 * const members = createArrayRows(form, "members", { keyOf: ({ id }) => id });
 * const before = createBaselineRows(form, "members", members);
 * const sides = before.compare(incoming.members); // Decide with these what to keep.
 * form.update({ values: merged, baseline: incoming });
 * ```
 *
 * A function apart from `createArrayRows`, so only a form that rebases ships it.
 */
export function createBaselineRows<V extends object, E, K extends ArrayKey<V>>(
  form: Pick<FormState<V, E>, "get" | "subscribe" | "beforeWrite">,
  key: K,
  { "~tracking": tracking }: Pick<ArrayRows<ArrayItem<V, K>>, "~tracking">,
): BaselineRows<ArrayItem<V, K>> {
  type T = ArrayItem<V, K>;
  const { listOf: currentOf, replace, keyOf } = tracking;
  type Snapshot = ReturnType<typeof form.get>;
  // `ArrayKey` checks that the field holds an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsOf = ({ baseline }: Snapshot) => own(baseline, key) as readonly T[];
  const none: RowList<T> = { items: [], rows: [] };

  /**
   * `items` with the rows of `list`, the baseline's last version, and then of
   * `current`. A row whose key the user changed is in both, with two keys.
   * When `items` has both, it goes with the one in `list`. When it has only
   * the user's, the row goes with that one, except while `comparing`, since the
   * baseline still holds another record for the row.
   */
  const match = (list: RowList<T>, current: RowList<T>, items: readonly T[], comparing: boolean): RowList<T> => {
    if (!keyOf) return replace(list, items);
    const keys = new Set(items.map((item) => keyOf(item)));
    const [known, used] = [new Map<RowKey, T>(), new Set<Row>()];
    /** Adds what `from` has that isn't there yet. `all` includes items that `items` doesn't have. */
    const add = (from: RowList<T>, all: boolean) => {
      for (const [index, item] of from.items.entries()) {
        const [row, itemKey] = [from.rows[index], keyOf(item)];
        if (!row || used.has(row) || known.has(itemKey) || !(all || keys.has(itemKey))) continue;
        known.set(itemKey, item);
        used.add(row);
      }
    };
    add(list, comparing);
    add(current, false);
    return replace({ items: [...known.values()], rows: [...used] }, items);
  };

  // The baseline's list in each snapshot. A rollback puts back an earlier snapshot, and so its list.
  let lists = new WeakMap<Snapshot, RowList<T>>();
  const listOf = (snapshot: Snapshot): RowList<T> => {
    let list = lists.get(snapshot);
    // Only a snapshot from before this was called has none.
    if (!list) {
      const [items, current] = [itemsOf(snapshot), currentOf(snapshot)];
      lists.set(snapshot, (list = current.items === items ? current : match(none, current, items, false)));
    }
    return list;
  };

  // The current array's list by the values it was in.
  let earlier = new WeakMap<object, RowList<T>>([[form.get().values, currentOf(form.get())]]);

  // The list of the last commit.
  let settled = listOf(form.get());
  let disposed = false;

  // After the hook of the array's own rows, which has the current list ready.
  const release = form.beforeWrite((next, before) => {
    const [items, current, last] = [itemsOf(next), currentOf(next), listOf(before)];
    earlier.set(next.values, current);
    const sent = next.baseline === before.baseline ? undefined : earlier.get(next.baseline);
    // A reset, or a rebase that took the array. An edit can also put back the
    // baseline's array, but its rows then only match by index without `keyOf`,
    // so the baseline's own rows still tell that the user had moved one.
    const together = current.items === items && (next.values === next.baseline || items !== settled.items);
    // A transaction that ends on the array it started with changed no rows.
    const known = [last, settled].find((list) => list.items === items);
    lists.set(next, sent ?? (together ? current : (known ?? match(last, current, items, false))));
  });
  const stop = form.subscribe((snapshot) => { settled = listOf(snapshot); });

  return {
    get: () => (disposed ? none : listOf(form.get())),
    compare(incoming) {
      if (disposed) return undefined;
      const [baseline, current] = [listOf(form.get()), currentOf(form.get())];
      return { baseline: baseline.rows, current: current.rows, incoming: match(baseline, current, incoming, true).rows };
    },
    dispose() {
      disposed = true;
      release();
      stop();
      settled = none;
      lists = new WeakMap();
      earlier = new WeakMap();
    },
  };
}
