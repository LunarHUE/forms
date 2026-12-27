import { equalValues, own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import { createRowTracker, type Row, type RowKey, type RowList, type RowTracker } from "./rows.js";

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

/** What `createBaselineRows` and the adapters' tests need of an array's rows. */
export interface RowTracking<T> extends Pick<RowTracker<T>, "keep" | "replace"> {
  /** The rows of `values` in any snapshot of the form, also one about to be written. Empty once disposed. */
  listOf(this: void, snapshot: { readonly values: object }): RowList<T>;
  /** The rows of any array that the form had, or that got its rows from `keep`. */
  known(this: void, items: readonly T[]): RowList<T> | undefined;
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
 * The rows of `withRows` for the internal `mountFields`, which reports stale
 * rows and can let go of them. Only `fieldRows` and tests use it.
 *
 * Each `setValue` or `reset` on the form itself matches rows as `replace`
 * does, and is refused before it changes anything if two items have the same
 * key. That goes for each write inside `run`, not only for the last. An array
 * that comes back has the rows it had, removed ones too.
 *
 * Call it once per array and form, and before anything that starts checks
 * subscribes to the form, so that `onStale` comes before the new checks.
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
  const none: RowList<T> = { items: [], rows: [] };

  let disposed = false;
  const { listOf, track, keep, replace, write } = createRowTracker<T>(
    keyOf,
    () => itemsOf(state.get()),
    (items) => { state.setValue(key, items); },
  );
  const read = (snapshot: Snapshot): RowList<T> => {
    if (disposed) return none;
    const items = itemsOf(snapshot);
    // Only a snapshot from before this was called has an array that isn't tracked.
    track(items);
    return listOf(items) ?? none;
  };

  // The list of the last commit.
  let settled = read(state.get());
  const stale = new Set<Row>();
  const report = () => {
    // One set for all commits. If a callback writes to the form, the nested
    // commit reports the rest before other listeners can start new checks.
    for (const row of stale) {
      stale.delete(row);
      onStale?.(row);
    }
  };

  const release = state.beforeWrite((next) => { track(itemsOf(next)); });
  const stop = state.subscribe((snapshot) => {
    const before = settled;
    settled = read(snapshot);
    if (settled === before) return;
    const items = new Map(settled.rows.map((row, index) => [row, settled.items[index]]));
    for (const [index, row] of before.rows.entries()) {
      if (!items.has(row) || !equalValues(items.get(row), before.items[index])) stale.add(row);
    }
    report();
  });

  const unlessDisposed =
    <A extends readonly unknown[]>(change: (...args: A) => void) =>
    (...args: A) => { if (!disposed) change(...args); };

  return {
    get: () => read(state.get()),
    "~tracking": { listOf: read, known: (items) => (disposed ? undefined : listOf(items)), keep, replace, ...(keyOf && { keyOf }) },
    replace: unlessDisposed((items: readonly T[]) => { state.setValue(key, items); }),
    insert: unlessDisposed(write.insert),
    set: unlessDisposed(write.set),
    remove: unlessDisposed(write.remove),
    move: unlessDisposed(write.move),
    dispose() {
      if (disposed) return;
      disposed = true;
      release();
      stop();
      for (const row of settled.rows) stale.add(row);
      settled = none;
      report();
    },
  };
}
