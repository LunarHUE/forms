import { own } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { Rollback } from "../internal/transaction.js";
import { indexOfRow, type Row, type RowKey, type RowList, type RowTracker } from "./rows.js";

/** The top-level fields of `V` that always hold an array of any length. Optional arrays and tuples don't count. */
type ArrayKey<V> = {
  [K in FormKey<V>]-?: V[K] extends readonly unknown[] ? (V[K][number][] extends V[K] ? K : never) : never;
}[FormKey<V>];

/** What one item of the array at `K` is. */
type ArrayItem<V, K extends FormKey<V>> = V[K] extends readonly (infer T)[] ? T : never;

/** The rows of one array on each side of a rebase, in item order, for `mergeRows`. */
export interface RowSides {
  readonly baseline: readonly Row[];
  readonly current: readonly Row[];
  readonly incoming: readonly Row[];
  /** The array's own, which reads the items of all sides. */
  readonly keyOf?: ((item: never) => RowKey) | undefined;
}

/** The tracked rows of one array and, by name, of each `each` field inside one of them. `form.rows(key)` returns one. */
export interface RowTree {
  readonly "~tracker": RowTracker<unknown>;
  readonly rows: (this: void, row: Row, name: string) => RowTree | undefined;
}

const none: RowList<never> = { items: [], rows: [] };

/**
 * `items` with the rows of `list`, the baseline's last version, and then of
 * `current`. A row whose key the user changed is in both, with two keys.
 * When `items` has both, it goes with the one in `list`. When it has only
 * the user's, the row goes with that one, except while `comparing`, since the
 * baseline still holds another record for the row.
 */
function match<T>({ replace, keyOf }: Pick<RowTracker<T>, "replace" | "keyOf">, list: RowList<T>, current: RowList<T>, items: readonly T[], comparing: boolean): RowList<T> {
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
}

/**
 * The rows to compare a new version of an array with. An incoming item has the
 * row of the baseline item with its key, or else of a row the user added with
 * that key. Without `keyOf` it has the baseline's row at its index. Any other
 * item gets a new row.
 *
 * Writes nothing. Throws when two incoming items have the same key.
 */
export function compareRows<T>(tracker: Pick<RowTracker<T>, "replace" | "keyOf">, baseline: RowList<T>, current: RowList<T>, incoming: readonly T[]): RowSides {
  return { baseline: baseline.rows, current: current.rows, incoming: match(tracker, baseline, current, incoming, true).rows, keyOf: tracker.keyOf };
}

/**
 * Tracks an array of the baseline, with the rows of `before`, its last version,
 * and of `current`. The arrays inside it come first, since those that aren't
 * tracked yet would get the rows of the current ones alone.
 */
function trackBaseline({ "~tracker": tracker, rows }: RowTree, items: readonly unknown[], before: RowList<unknown>, current: RowList<unknown>, undo?: Rollback): void {
  if (tracker.listOf(items)) return;
  const list = match(tracker, before, current, items, false);
  for (const [index, item] of items.entries()) {
    const row = list.rows[index];
    if (!row || typeof item !== "object" || !item) continue;
    /** The rows of the array at `name` in the same row of another list. */
    const inside = (from: RowList<unknown>, name: string, { listOf }: RowTracker<unknown>) => {
      const other = from.items[indexOfRow(from.rows, row)];
      return (typeof other === "object" && other && listOf(own(other, name))) || none;
    };
    for (const [name, value] of Object.entries(item)) {
      const inner = Array.isArray(value) ? rows(row, name) : undefined;
      // `inner` has the rows of an `each` field, whose value is this array.
      if (inner) trackBaseline(inner, value, inside(before, name, inner["~tracker"]), inside(current, name, inner["~tracker"]), undo);
    }
  }
  tracker.track(items, undo, list);
}

/** The rows of the array at one key of the form's baseline. */
export interface BaselineRows<T> {
  /** The baseline's items and their rows. Inside `run` this includes the writes so far. Empty once disposed. */
  get(this: void): RowList<T>;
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
 * the user's, gets its rows from the baseline before it, matched as in
 * `compareRows`. `inside` finds the rows in a row, whose arrays are kept alike.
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
  inside: RowTree["rows"] = () => undefined,
): BaselineRows<ArrayItem<V, K>> {
  type T = ArrayItem<V, K>;
  const { listOf } = tracking;
  // The same tracker behind a loose type. Only its own items reach it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const tree: RowTree = { "~tracker": tracking as unknown as RowTracker<unknown>, rows: inside };
  type Snapshot = ReturnType<typeof form.get>;
  // `ArrayKey` checks that the field holds an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsOf = ({ baseline }: Snapshot) => own(baseline, key) as readonly T[];
  const currentOf = ({ values }: Snapshot) => listOf(own(values, key)) ?? none;

  /** The baseline's list. Only a baseline from before this was called can have none. */
  const read = (): RowList<T> => {
    const items = itemsOf(form.get());
    const list = listOf(items);
    if (list) return list;
    trackBaseline(tree, items, none, currentOf(form.get()));
    return listOf(items) ?? none;
  };

  let disposed = false;
  read();
  // After the hook of the array's own rows, which has the current list ready.
  const release = form.beforeWrite((next, _previous, undo) => {
    const items = itemsOf(next);
    if (!listOf(items)) trackBaseline(tree, items, read(), currentOf(next), undo);
  });

  return {
    get: () => (disposed ? none : read()),
    dispose() {
      disposed = true;
      release();
    },
  };
}
