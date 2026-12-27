import type { Rollback } from "../internal/transaction.js";
import { sameEntries } from "../internal/equality.js";

/** What a list's own key function returns for an item. Keys compare as in a `Map`, so `1` and `"1"` differ. */
export type RowKey = string | number;

/**
 * The identity of one row. The object itself is the identity, so compare it
 * with `===` or use it as a `Map` key. It stays with the row through moves and
 * edits, and a removed row's identity is never given to another row.
 */
export interface Row {
  /** For ids, paths and rendering. Unique in its `Rows` instance, but the same in two instances built by the same steps. */
  readonly id: string;
}

/** The items of one list and the row of each, as one immutable value. Keeping an old list is enough to go back to it. */
export interface RowList<T> {
  readonly items: readonly T[];
  /** The row of each item, in item order. The same array until a row is added, removed or moved. */
  readonly rows: readonly Row[];
}

/**
 * Makes the row lists of one array in one form. Each function returns the next
 * list and changes nothing it is given, or returns `list` itself when there is
 * nothing to do. One that throws returns no list, so the caller's list stays.
 */
export interface Rows<T> {
  /** A list with a new row for every item, for a first value or a reset. */
  create(this: void, items: readonly T[]): RowList<T>;
  /**
   * Swaps the whole array. An item keeps the row that had its key before, and
   * any other item gets a new one. Without a key function rows stay by index.
   */
  replace(this: void, list: RowList<T>, items: readonly T[]): RowList<T>;
  /** Adds a new row. The index is clamped to the list. */
  insert(this: void, list: RowList<T>, index: number, item: T): RowList<T>;
  /** Replaces the item of `row`, even when its key changes. Does nothing when the row is gone. */
  set(this: void, list: RowList<T>, row: Row, item: T): RowList<T>;
  /** Does nothing when the row is gone. */
  remove(this: void, list: RowList<T>, row: Row): RowList<T>;
  /** Moves `row` to the index it should end up at, clamped to the list. Does nothing when the row is gone. */
  move(this: void, list: RowList<T>, row: Row, to: number): RowList<T>;
}

/**
 * Tracks the rows of one array. Call it once per array and form instance, and
 * pass it only the lists it made. It holds no list, so put the current one in
 * the transactional state, where a rollback restores the rows with the items.
 *
 * `keyOf` matches items when the whole array is replaced. Two items with the
 * same key throw. Return something the user can't edit, such as a record id.
 *
 * ```ts
 * const members = createRows((member: Member) => member.id);
 * let list = members.create(initial);
 * const [row] = list.rows;
 * list = members.replace(list, reordered); // `row` still belongs to the same member
 * ```
 */
export function createRows<T>(keyOf?: (item: T) => RowKey): Rows<T> {
  // Outside the lists, so an id used in a rolled back change isn't used again.
  let next = 0;
  const fresh = (): Row => ({ id: `k${next++}` });

  /** The index of each key, in item order. Throws when two items share one. */
  const indexKeys = (items: readonly T[]): Map<RowKey, number> => {
    const indexes = new Map<RowKey, number>();
    for (const [index, item] of items.entries()) {
      const key = keyOf ? keyOf(item) : index;
      if (indexes.has(key)) throw new Error(`Two rows have the key ${JSON.stringify(key)}. Each row needs its own.`);
      indexes.set(key, index);
    }
    return indexes;
  };

  const replace = (list: RowList<T>, items: readonly T[]): RowList<T> => {
    if (items === list.items) return list;
    const known = indexKeys(list.items);
    const rows = [...indexKeys(items).keys()].map((key) => list.rows[known.get(key) ?? -1] ?? fresh());
    return { items, rows: sameEntries(rows, list.rows) ? list.rows : rows };
  };

  /** A copy of `list` with `change` made to its items and to its rows alike. */
  const edit = (list: RowList<T>, change: (entries: unknown[]) => void): RowList<T> => {
    const copy = { items: [...list.items], rows: [...list.rows] };
    change(copy.items);
    change(copy.rows);
    return copy;
  };

  return {
    create: (items) => replace({ items: [], rows: [] }, items),
    replace,
    insert(list, index, item) {
      const at = Math.max(0, index);
      const items = [...list.items];
      items.splice(at, 0, item);
      indexKeys(items);
      const rows = [...list.rows];
      rows.splice(at, 0, fresh());
      return { items, rows };
    },
    set(list, row, item) {
      const at = indexOfRow(list.rows, row);
      if (at < 0 || Object.is(list.items[at], item)) return list;
      const items = [...list.items];
      items[at] = item;
      // Most edits leave the key alone, so they don't read those of the other rows.
      // The index is in the list, whose items are `T`s.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      if (keyOf && keyOf(item) !== keyOf(list.items[at] as T)) indexKeys(items);
      return { items, rows: list.rows };
    },
    remove(list, row) {
      const at = indexOfRow(list.rows, row);
      return at < 0 ? list : edit(list, (entries) => { entries.splice(at, 1); });
    },
    move(list, row, to) {
      const from = indexOfRow(list.rows, row);
      const at = Math.max(0, Math.min(to, list.rows.length - 1));
      if (from < 0 || at === from) return list;
      return edit(list, (entries) => { entries.splice(at, 0, ...entries.splice(from, 1)); });
    },
  };
}

/** The index of each row, by the array of rows. An edit keeps that array, so only a move, an insert or a removal makes a new index. */
const indexes = /* @__PURE__ */ new WeakMap<readonly Row[], ReadonlyMap<Row, number>>();

/** The index of `row` in `rows`, or -1. `rows` must never change. */
export function indexOfRow(rows: readonly Row[], row: Row): number {
  let index = indexes.get(rows);
  if (!index) indexes.set(rows, (index = new Map(rows.map((each, at) => [each, at]))));
  return index.get(row) ?? -1;
}

/** The rows of one array of a form, whoever writes the array. */
export interface RowTracker<T> extends Omit<Rows<T>, "create" | "insert" | "set" | "remove" | "move"> {
  /** The list of the current array, or the last one read once there is no array. */
  get(this: void): RowList<T>;
  /** The first list tracked. */
  first(this: void): RowList<T>;
  /** The list of an array that was tracked, in any state of the form. */
  listOf(this: void, items: unknown): RowList<T> | undefined;
  /** Takes an array that is about to be written, and first the current one. Throws when two items have the same key. */
  track(this: void, items: readonly T[], undo?: Rollback): void;
  /** Gives `list.items` the rows of `list`, when they weren't matched by `track`. */
  keep(this: void, list: RowList<T>): void;
  /** As in `Rows`, on the current list. Each writes the list it makes. */
  readonly write: {
    readonly [Name in "replace" | "insert" | "set" | "remove" | "move"]: Rows<T>[Name] extends (list: RowList<T>, ...args: infer Args) => unknown
      ? (this: void, ...args: Args) => void
      : never;
  };
}

/**
 * Keeps the rows of one array in step with whoever writes to it, as long as
 * `track` gets each array first. It keeps them by array, so a rollback, a reset
 * or an undo that puts back an array puts back its rows, removed ones too.
 *
 * `current` returns the form's array and `write` replaces it. `inside` is
 * called with each new list and the one before it, and may refuse it with a throw.
 */
export function createRowTracker<T>(
  keyOf: ((item: T) => RowKey) | undefined,
  current: () => unknown,
  write: (items: readonly T[]) => void,
  inside?: (list: RowList<T>, before: RowList<T>, undo?: Rollback) => void,
): RowTracker<T> {
  const rows = createRows<T>(keyOf);
  const none: RowList<T> = { items: [], rows: [] };
  const lists = new WeakMap<object, RowList<T>>();
  // Only arrays are ever keys. A `WeakMap` finds nothing for any other value.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const listOf = (items: unknown) => lists.get(items as object);
  let first = none;
  let last = none;
  /** The list that a write through this makes. */
  let written = none;
  const get = () => (last = listOf(current()) ?? last);
  const edit =
    <A extends readonly unknown[]>(change: (list: RowList<T>, ...args: A) => RowList<T>) =>
    (...args: A): void => {
      const list = get();
      const next = change(list, ...args);
      if (next === list) return;
      written = next;
      write(next.items);
    };
  return {
    get,
    first: () => first,
    listOf,
    track(items, undo) {
      if (lists.has(items)) return;
      const before = get();
      // An edit comes with its own rows, so they aren't matched by key.
      const list = written.items === items ? written : rows.replace(before, items);
      // Before `inside`, whose rows start with it.
      if (first === none) last = first = list;
      inside?.(list, before, undo);
      // Last, so that an array refused for the rows inside it is refused again.
      lists.set(items, list);
      undo?.push(() => { lists.delete(items); });
    },
    keep: (list) => void lists.set(list.items, list),
    replace: rows.replace,
    write: { replace: edit(rows.replace), insert: edit(rows.insert), set: edit(rows.set), remove: edit(rows.remove), move: edit(rows.move) },
  };
}
