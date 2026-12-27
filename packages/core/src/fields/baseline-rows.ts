import { own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { Row, RowKey, RowList, RowTracker } from "./rows.js";

/** The top-level fields of `V` that always hold an array of any length. Optional arrays and tuples don't count. */
type ArrayKey<V> = {
  [K in FormKey<V>]-?: V[K] extends readonly unknown[] ? (V[K][number][] extends V[K] ? K : never) : never;
}[FormKey<V>];

/** What one item of the array at `K` is. */
type ArrayItem<V, K extends FormKey<V>> = V[K] extends readonly (infer T)[] ? T : never;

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
 * also without `keyOf`. The tracker belongs to the mounted `each` field.
 *
 * An array keeps its rows wherever it is. So the baseline has the rows of the
 * values it was made from, after a reset, a save or a rebase that took the
 * array. An array that is only in the baseline, as after a rebase that kept
 * the user's, gets its rows from the baseline before it, matched as in `compare`.
 *
 * A rollback puts the rows back. A new baseline with two items of the same key
 * is refused before anything changes, as any other write is.
 *
 * Install before the first rebase, after the hook that tracks current values.
 */
export function createBaselineRows<V extends object, E, K extends ArrayKey<V>>(
  form: Pick<FormState<V, E>, "get" | "beforeWrite">,
  key: K,
  tracking: RowTracker<ArrayItem<V, K>>,
): BaselineRows<ArrayItem<V, K>> {
  type T = ArrayItem<V, K>;
  const { listOf, track, replace, keyOf } = tracking;
  type Snapshot = ReturnType<typeof form.get>;
  // `ArrayKey` checks that the field holds an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsOf = ({ baseline }: Snapshot) => own(baseline, key) as readonly T[];
  const none: RowList<T> = { items: [], rows: [] };
  const currentOf = ({ values }: Snapshot) => listOf(own(values, key)) ?? none;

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

  /** The baseline's list. Only a baseline from before this was called can have none. */
  const read = (): RowList<T> => {
    const items = itemsOf(form.get());
    let list = listOf(items);
    if (!list) {
      list = match(none, currentOf(form.get()), items, false);
      track(items, undefined, list);
    }
    return list;
  };

  let disposed = false;
  read();
  // After the hook of the array's own rows, which has the current list ready.
  const release = form.beforeWrite((next, _previous, undo) => {
    const items = itemsOf(next);
    if (!listOf(items)) track(items, undo, match(read(), currentOf(next), items, false));
  });

  return {
    get: () => (disposed ? none : read()),
    compare(incoming) {
      if (disposed) return undefined;
      const [baseline, current] = [read(), currentOf(form.get())];
      return { baseline: baseline.rows, current: current.rows, incoming: match(baseline, current, incoming, true).rows };
    },
    dispose() {
      disposed = true;
      release();
    },
  };
}
