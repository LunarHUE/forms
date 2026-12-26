import type { HeadlessForm } from "../define/headless.js";
import type { DeepReadonly } from "../value.js";
import { createRows, type Row, type RowKey, type RowList } from "./rows.js";

/** What `RowFieldHandle` reads. It keeps its identity until the value changes. */
export interface RowFieldState<T> {
  readonly value: DeepReadonly<T>;
}

/** One field of one row. It follows the row when the row moves. */
export interface RowFieldHandle<T> {
  readonly key: string;
  /** The field's current state. Once the row is gone, the last one this read, or else its first. */
  get(this: void): RowFieldState<T>;
  /** Internal: the state the form started with, which the adapters hydrate with. The current one for a row added later. */
  readonly "~initial": (this: void) => RowFieldState<T>;
  /**
   * Calls `listener` after each commit that changed the array, so also when this
   * value is the same. `get` then returns the same object. Returns the function that unsubscribes.
   */
  subscribe(this: void, listener: () => void): () => void;
  /** Replaces the value as a user edit of the array. Does nothing when the row is gone. */
  readonly setValue: (this: void, value: T) => void;
}

/**
 * The rows of one `each` field. Each write is one commit, or part of the
 * surrounding `run`, and counts as a user edit of the array. A write that
 * gives two rows the same key throws and changes nothing.
 */
export interface KeyedRows<T> {
  /** The current items and their rows. Inside `run` this includes the writes so far. */
  get(this: void): RowList<T>;
  /** Internal: the rows the form started with, which the adapters hydrate with. */
  readonly "~initial": (this: void) => RowList<T>;
  /** Calls `listener` after each commit that changed the array, its flags or its errors. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
  /** Returns the handle of one field of `row`, the same one on every call. */
  field<K extends keyof T & string>(this: void, row: Row, key: K): RowFieldHandle<T[K]>;
  /** Adds a new row. The index is clamped to the list. */
  insert(this: void, index: number, item: T): void;
  /** Replaces the item of `row`. Does nothing when the row is gone. */
  set(this: void, row: Row, item: T): void;
  /** Does nothing when the row is gone. */
  remove(this: void, row: Row): void;
  /** Moves `row` to the index it should end up at, clamped to the list. Does nothing when the row is gone. */
  move(this: void, row: Row, to: number): void;
}

type Item = Readonly<Record<string, unknown>>;

const itemOf = ({ items, rows }: RowList<Item>, row: Row): Item | undefined => items[rows.indexOf(row)];

/**
 * Keeps the rows of the array at `key` in step with a mounted form, whoever
 * writes to it. It uses only the form's own members, so a form without rows
 * has no code for them. Unlike `createArrayRows` it reports no stale rows and
 * has no `dispose`. The form holds it, and both go away together.
 */
export function createKeyedRows(
  form: Pick<HeadlessForm<Record<string, unknown>, unknown>, "get" | "beforeWrite" | "field">,
  key: string,
  keyOf?: (item: Item) => RowKey,
): KeyedRows<Item> {
  const rows = createRows(keyOf);
  const array = form.field(key);
  // By array, so a rollback or a reset that puts back an array puts back its rows.
  const lists = new WeakMap<readonly Item[], RowList<Item>>();
  // `withRows` calls this only for `each` fields, whose value is an array.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const itemsOf = ({ values }: Pick<ReturnType<typeof form.get>, "values">) => values[key] as readonly Item[];
  const first = rows.create(itemsOf(form.get()));
  lists.set(first.items, first);
  // The hook below has seen every other array.
  const get = () => lists.get(itemsOf(form.get())) ?? first;
  form.beforeWrite((next) => {
    const items = itemsOf(next);
    // The form still has the previous array. Two rows with the same key throw here, before the write.
    lists.set(items, lists.get(items) ?? rows.replace(get(), items));
  });
  /** Writes the list that `change` makes. */
  const edit = <A extends readonly unknown[]>(change: (list: RowList<Item>, ...args: A) => RowList<Item>) => (...args: A): void => {
    const list = change(get(), ...args);
    // Its own rows, so that the hook above doesn't match them by key.
    lists.set(list.items, list);
    array.setValue(list.items);
  };
  const set = edit(rows.set);

  const makeField = (row: Row, name: string): RowFieldHandle<unknown> => {
    const started = itemOf(first, row);
    const initial: RowFieldState<unknown> = { value: started?.[name] };
    // The last state read. A row can be gone before a late component hydrates with it, so its first one counts.
    let state = initial;
    const read = () => {
      const item = itemOf(get(), row);
      if (item && !Object.is(item[name], state.value)) state = { value: item[name] };
      return state;
    };
    return {
      key: name,
      get: read,
      "~initial": () => (started ? initial : read()),
      subscribe: array.subscribe,
      setValue(value) {
        const item = itemOf(get(), row);
        if (item && !Object.is(item[name], value)) set(row, { ...item, [name]: value });
      },
    };
  };

  const fields = new WeakMap<Row, Map<string, RowFieldHandle<unknown>>>();
  return {
    get,
    "~initial": () => first,
    subscribe: array.subscribe,
    field(row, name) {
      let known = fields.get(row);
      if (!known) fields.set(row, (known = new Map()));
      let handle = known.get(name);
      if (!handle) known.set(name, (handle = makeField(row, name)));
      return handle;
    },
    insert: edit(rows.insert),
    set,
    remove: edit(rows.remove),
    move: edit(rows.move),
  };
}
