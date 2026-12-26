import { equalValues, own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import { createRows, type Row, type RowKey, type RowList, type Rows } from "./rows.js";

/** The top-level fields of `V` that always hold an array of any length. Optional arrays and tuples don't count. */
export type ArrayKey<V> = {
  [K in FormKey<V>]-?: V[K] extends readonly unknown[] ? (V[K][number][] extends V[K] ? K : never) : never;
}[FormKey<V>];

/** What one item of the array at `K` is. */
export type ArrayItem<V, K extends FormKey<V>> = V[K] extends readonly (infer T)[] ? T : never;

export interface ArrayRowsOptions<T> {
  /** Matches items when the whole array is replaced, as in `createRows`. Without it rows stay by index. */
  readonly keyOf?: ((item: T) => RowKey) | undefined;
  /**
   * Called after a commit for each row that is gone, or whose item no longer
   * equals the one before the commit. A rolled back change never gets here.
   * Pass the `cancel` of the form's `createAsyncChecks`. It must not throw.
   */
  readonly onStale?: ((row: Row) => void) | undefined;
}

/** What features need of an array's rows, so that theirs are the same objects. */
export interface RowTracking<T> {
  /** The rows of `values` in any snapshot of the form, also one about to be written. Empty once disposed. */
  listOf(this: void, snapshot: { readonly values: object }): RowList<T>;
  /** As in `Rows`. The new rows have ids that no other row of the array has. */
  replace: Rows<T>["replace"];
  /**
   * Commits the list that `change` makes, with the rows it gives the items.
   * Its rows must come from the list it gets or be new. Returning that list
   * writes nothing. Does nothing once disposed.
   */
  write(this: void, change: (list: RowList<T>) => RowList<T>): void;
  /** The option, when there is one. */
  keyOf?(this: void, item: T): RowKey;
}

/**
 * The rows of one array field. Each write is one commit, or part of the
 * surrounding `run`, and counts as a user edit of the field. Two items with
 * the same key throw and change nothing. Does nothing once disposed.
 */
export interface ArrayRows<T> {
  /** The current items and their rows. Inside `run` this includes the writes so far. Empty once disposed. */
  get(this: void): RowList<T>;
  readonly "~tracking": RowTracking<T>;
  /** Swaps the whole array and keeps the rows that `keyOf` matches. */
  replace(this: void, items: readonly T[]): void;
  /** Adds a new row. The index is clamped to the list. */
  insert(this: void, index: number, item: T): void;
  /** Replaces the item of `row`. Does nothing when the row is gone. */
  set(this: void, row: Row, item: T): void;
  /** Does nothing when the row is gone. */
  remove(this: void, row: Row): void;
  /** Moves `row` to the index it should end up at, clamped to the list. Does nothing when the row is gone. */
  move(this: void, row: Row, to: number): void;
  /** Lets go of the form and of every row, and reports the rows as stale. The form keeps its values. */
  dispose(this: void): void;
}

/**
 * Keeps the rows of the array at `key` in step with the form, whoever writes
 * to it. Each `setValue` or `reset` on the form itself matches rows as
 * `replace` does, and is refused before it changes anything if two items have
 * the same key. That goes for each write inside `run`, not only for the last.
 *
 * Call it once per array and form, and before anything that starts checks
 * subscribes to the form, so that `onStale` comes before the new checks.
 * Start checks after the commit, not inside `run`. An unchanged row keeps its
 * check through a reset, so call `cancelAll` first to drop those too.
 *
 * ```ts
 * const checks = createAsyncChecks<Row>();
 * const members = createArrayRows(form, "members", { keyOf: ({ id }) => id, onStale: checks.cancel });
 * members.move(row, 0);
 * ```
 *
 * A function apart from the form state, so a form without rows doesn't ship it.
 */
export function createArrayRows<V extends object, E, K extends ArrayKey<V>>(
  form: FormState<V, E>,
  key: K,
  { keyOf, onStale }: ArrayRowsOptions<ArrayItem<V, K>> = {},
): ArrayRows<ArrayItem<V, K>> {
  type T = ArrayItem<V, K>;
  // The state behind the loose types below. `ArrayKey` checks that the field holds an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = form as unknown as FormState<Record<string, unknown>, unknown>;
  type Snapshot = Parameters<RowTracking<T>["listOf"]>[0];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsOf = ({ values }: Snapshot) => own(values, key) as readonly T[];

  const rows = createRows<T>(keyOf);
  // The list of each snapshot. A rollback puts back an earlier snapshot, and so its list.
  let lists = new WeakMap<Snapshot, RowList<T>>();
  const listOf = (snapshot: Snapshot): RowList<T> => {
    let list = lists.get(snapshot);
    // Only a snapshot from before this was called has none.
    if (!list) lists.set(snapshot, (list = rows.create(itemsOf(snapshot))));
    return list;
  };

  // The list of the last commit.
  let settled = listOf(state.get());
  // The list a write through this makes, until the hook below takes it.
  let written: RowList<T> | undefined;
  let disposed = false;
  const stale = new Set<Row>();

  const release = state.beforeWrite((next, current) => {
    const items = itemsOf(next);
    // A transaction that ends on the array it started with changed no rows.
    const known = [settled, written].find((list) => list?.items === items);
    written = undefined;
    lists.set(next, known ?? rows.replace(listOf(current), items));
  });

  const read = (snapshot: Snapshot): RowList<T> => (disposed ? settled : listOf(snapshot));
  const get = () => read(state.get());

  const write = (change: (list: RowList<T>) => RowList<T>) => {
    if (disposed) return;
    const list = get();
    const next = change(list);
    if (next === list) return;
    written = next;
    state.setValue(key, next.items);
  };

  const report = () => {
    // One set for all commits. If a callback writes to the form, the nested
    // commit reports the rest before other listeners can start new checks.
    for (const row of stale) {
      stale.delete(row);
      onStale?.(row);
    }
  };

  const stop = state.subscribe((snapshot) => {
    const before = settled;
    settled = listOf(snapshot);
    if (settled === before) return;
    const items = new Map(settled.rows.map((row, index) => [row, settled.items[index]]));
    for (const [index, row] of before.rows.entries()) {
      if (!items.has(row) || !equalValues(items.get(row), before.items[index])) stale.add(row);
    }
    report();
  });

  return {
    get,
    "~tracking": { listOf: read, replace: rows.replace, write, ...(keyOf && { keyOf }) },
    replace: (items) => { write((list) => rows.replace(list, items)); },
    insert: (index, item) => { write((list) => rows.insert(list, index, item)); },
    set: (row, item) => { write((list) => rows.set(list, row, item)); },
    remove: (row) => { write((list) => rows.remove(list, row)); },
    move: (row, to) => { write((list) => rows.move(list, row, to)); },
    dispose() {
      if (disposed) return;
      disposed = true;
      release();
      stop();
      for (const row of settled.rows) stale.add(row);
      settled = { items: [], rows: [] };
      lists = new WeakMap();
      report();
    },
  };
}
