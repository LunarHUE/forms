import { own } from "../internal/equality.js";
import type { DeepReadonly } from "../value.js";
import type { EachField } from "./each.js";
import type { Fieldset, FieldsetInput } from "./fieldset.js";
import { createRows, type Row, type RowList } from "./rows.js";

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
  /** Internal: the rows the form started with, which the adapters hydrate with. Inside a row added later, those it was added with. */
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

/** The names of the `each` fields directly in `F`. */
export type EachKey<F> = { [K in keyof F & string]: F[K] extends EachField ? K : never }[keyof F & string];

/** The rows of the `each` field `T`, such as `EachRows<typeof members>`. With `each` fields of its own a row also has `rows`. */
export type EachRows<T> = T extends EachField<infer F>
  ? KeyedRows<FieldsetInput<F>> & ([EachKey<F>] extends [never] ? unknown : { readonly rows: NestedRows<F> })
  : never;

/**
 * Returns the rows of the `each` field at `key` inside `row`, the same object
 * on every call. They follow `row` when it moves. Once `row` is gone, they
 * stay as last read and writing to them does nothing.
 */
export type NestedRows<F extends Fieldset> = <K extends EachKey<F>>(this: void, row: Row, key: K) => EachRows<F[K]>;

type Item = Readonly<Record<string, unknown>>;

/** Where an array is read and written. Either a form's field or, for a nested array, a row's. */
interface ArrayHandle extends Pick<RowFieldHandle<unknown>, "subscribe" | "setValue"> {
  get(this: void): { readonly value: unknown };
}

/** The rows of one array, with what only this module and `withRows` use. */
interface TrackedRows extends KeyedRows<Item> {
  readonly rows: (this: void, row: Row, key: string) => KeyedRows<Item> | undefined;
  /** As in `ItemRows`, for the array. */
  readonly "~track": (this: void, items: readonly Item[]) => void;
}

/** The rows of each array in one item, which is a form's values or a row's. */
interface ItemRows {
  /** The rows of the `each` field at `key`, or undefined when it isn't one. */
  readonly rows: (this: void, key: string) => KeyedRows<Item> | undefined;
  /**
   * Takes an item that is about to be written, and first the current one, and
   * matches the rows in it at any depth. Throws when two in one array have the same key.
   */
  readonly track: (this: void, item: Item) => void;
}

/** Keeps the rows of every `each` field directly in `fields`. `field` returns the handle of one. */
export function createItemRows(fields: Fieldset, field: (key: string) => ArrayHandle): ItemRows {
  const made = new Map<string, TrackedRows>();
  for (const [key, node] of Object.entries(fields)) {
    // Only `each` fields have it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    if (own(node, "~each")) made.set(key, createKeyedRows(field(key), node as EachField));
  }
  return {
    rows: (key) => made.get(key),
    track(item) {
      // An `each` field's value is an array.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      for (const [key, rows] of made) rows["~track"](item[key] as readonly Item[]);
    },
  };
}

const none: RowList<never> = { items: [], rows: [] };

const itemOf = ({ items, rows }: RowList<Item>, row: Row): Item | undefined => items[rows.indexOf(row)];

/**
 * Keeps the rows of the array behind `array` in step with whoever writes to
 * it, as long as `track` gets each value first. Unlike `createArrayRows` it
 * reports no stale rows and has no `dispose`. The form holds the top-level
 * rows and each row those inside it, and they go away together.
 */
function createKeyedRows(array: ArrayHandle, each: EachField): TrackedRows {
  // The field's rows are what its `keyOf` takes.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const rows = createRows<Item>(each.keyOf as never);
  // By array, so a rollback or a reset that puts back an array puts back its rows.
  const lists = new WeakMap<object, RowList<Item>>();
  /** The first list tracked. */
  let first: RowList<Item> = none;
  // `track` has seen every array, and so every value but the one a new row's field starts without.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const get = () => lists.get(array.get().value as object) ?? first;
  /** The list that `edit` is writing. */
  let written = first;

  /** Writes the list that `change` makes. */
  const edit = <A extends readonly unknown[]>(change: (list: RowList<Item>, ...args: A) => RowList<Item>) => (...args: A): void => {
    written = change(get(), ...args);
    array.setValue(written.items);
  };
  const set = edit(rows.set);

  const makeField = (row: Row, name: string): RowFieldHandle<unknown> => {
    const started = itemOf(first, row);
    const initial: RowFieldState<unknown> = { value: started?.[name] };
    // The last state read. A row can be gone before a late component hydrates with it, so its first one counts.
    let state = initial;
    const current = () => itemOf(get(), row);
    const read = () => {
      const item = current();
      if (item && !Object.is(item[name], state.value)) state = { value: item[name] };
      return state;
    };
    return {
      key: name,
      get: read,
      "~initial": () => (started ? initial : read()),
      subscribe: array.subscribe,
      setValue(value) {
        const item = current();
        if (item && !Object.is(item[name], value)) set(row, { ...item, [name]: value });
      },
    };
  };

  const parts = new WeakMap<Row, ItemRows & { readonly field: (name: string) => RowFieldHandle<unknown> }>();
  /** The handles of one row's fields and the rows inside it. */
  const partsOf = (row: Row) => {
    let known = parts.get(row);
    if (!known) {
      const handles = new Map<string, RowFieldHandle<unknown>>();
      const field = (name: string) => {
        let handle = handles.get(name);
        if (!handle) handles.set(name, (handle = makeField(row, name)));
        return handle;
      };
      parts.set(row, (known = { field, ...createItemRows(each.row, field) }));
    }
    return known;
  };

  return {
    get,
    "~initial": () => first,
    "~track"(items) {
      if (lists.has(items)) return;
      // The form still has the previous array. An edit comes with its own rows, so they aren't matched by key.
      const list = written.items === items ? written : rows.replace(get(), items);
      // Before the rows inside, whose handles start with it.
      if (first === none) first = list;
      for (const [index, row] of list.rows.entries()) {
        // The list has a row for each item.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        partsOf(row).track(items[index] as Item);
      }
      // Last, so that an array refused for the rows inside it is refused again.
      lists.set(items, list);
    },
    subscribe: array.subscribe,
    field: (row, name) => partsOf(row).field(name),
    rows: (row, key) => partsOf(row).rows(key),
    insert: edit(rows.insert),
    set,
    remove: edit(rows.remove),
    move: edit(rows.move),
  };
}
