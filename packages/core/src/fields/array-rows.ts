import { equalValues, own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import { createRows, type Row, type RowKey, type RowList } from "./rows.js";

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

/**
 * The rows of one array field. Each write is one commit, or part of the
 * surrounding `run`, and counts as a user edit of the field. One that throws,
 * for two items with the same key, changes nothing. Does nothing once disposed.
 */
export interface ArrayRows<T> {
  /** The current items and their rows. Inside `run` this includes the writes so far. Empty once disposed. */
  get(this: void): RowList<T>;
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
 * to it. After a `setValue` or `reset` on the form itself, rows are matched as
 * in `replace`. Such a write can't be refused, so if it leaves two items with
 * the same key, it throws after its commit, and `get` throws until another write fixes that.
 *
 * Call it once per array and form, outside `run` and before anything that
 * uses its rows subscribes to the form, so that this sees each commit first.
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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsNow = () => own(state.get().values, key) as readonly T[];

  // A write puts a token for its list in the form's snapshot, next to `values`.
  // The form carries the member along unseen, so a rollback brings back the
  // token of the list it returns to. The lists stay here, and a snapshot that
  // outlives this holds no rows.
  const member = `rows:${key}`;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const tokenNow = () => own(state.get(), member) as object | undefined;
  let lists = new WeakMap<object, RowList<T>>();
  const store = (list: RowList<T>) => {
    const token = {};
    lists.set(token, list);
    state.update({ [member]: token });
  };

  const rows = createRows<T>(keyOf);
  // The list of the last commit, and the token that commit had.
  let settled = rows.create(itemsNow());
  let settledToken = tokenNow();
  let disposed = false;
  const stale = new Set<Row>();

  /** The list as last written or read in this transaction. */
  const drafted = (): RowList<T> => {
    const token = tokenNow();
    // A write that didn't come through here leaves the token as it was, so an old one says nothing.
    return (token && token !== settledToken && lists.get(token)) || settled;
  };

  /** The list for the form's current items. Writes nothing. */
  const current = (): RowList<T> => {
    const items = itemsNow();
    return items === settled.items ? settled : rows.replace(drafted(), items);
  };

  const get = (): RowList<T> => {
    if (disposed) return settled;
    const list = current();
    if (list === drafted()) return list;
    // Remember rows made for a direct write, so that the next one in this transaction finds them.
    store(list);
    // Read again. In a listener that came before this one, that was a commit, and others may have written.
    return current();
  };

  const write = (change: () => RowList<T>) => {
    if (disposed) return;
    state.run(() => {
      const next = change();
      if (next.items === itemsNow()) return;
      state.setValue(key, next.items);
      store(next);
    });
  };

  const report = () => {
    // One set for all commits. If a callback writes to the form, the nested
    // commit reports the rest before other listeners can start new checks.
    for (const row of stale) {
      stale.delete(row);
      onStale?.(row);
    }
  };

  const stop = state.subscribe(() => {
    const before = settled;
    settled = current();
    settledToken = tokenNow();
    if (settled === before) return;
    const items = new Map(settled.rows.map((row, index) => [row, settled.items[index]]));
    for (const [index, row] of before.rows.entries()) {
      if (!items.has(row) || !equalValues(items.get(row), before.items[index])) stale.add(row);
    }
    report();
  });

  return {
    get,
    replace: (items) => {
      // Not from `get`, which throws while the form holds two items with the same key.
      write(() => (items === settled.items ? settled : rows.replace(drafted(), items)));
    },
    insert: (index, item) => { write(() => rows.insert(get(), index, item)); },
    set: (row, item) => { write(() => rows.set(get(), row, item)); },
    remove: (row) => { write(() => rows.remove(get(), row)); },
    move: (row, to) => { write(() => rows.move(get(), row, to)); },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      for (const row of settled.rows) stale.add(row);
      settled = { items: [], rows: [] };
      lists = new WeakMap();
      report();
    },
  };
}
