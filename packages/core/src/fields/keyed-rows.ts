import { equalValues, own, sameAt, sameEntries } from "../internal/equality.js";
import { type Cell, cellsOf, type FormStateSnapshot } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import type { TransactionState } from "../internal/transaction.js";
import type { DeepReadonly } from "../value.js";
import type { EachField } from "./each.js";
import type { Fieldset, FieldsetInput } from "./fieldset.js";
import { createRows, type Row, type RowList } from "./rows.js";

/** What `RowFieldHandle` reads. It keeps its identity until its contents change. */
export interface RowFieldState<T> {
  readonly value: DeepReadonly<T>;
  /** True when the value differs from the same row's in the baseline, wherever the row is now. In a row added since, a value other than undefined is dirty. */
  readonly dirty: boolean;
  /** The field's own flag, which leaves the array's alone. */
  readonly touched: boolean;
}

/** One field of one row. It follows the row when the row moves. */
export interface RowFieldHandle<T> {
  readonly key: string;
  /** The field's current state. Once the row is gone, the last one this read, or else its first. */
  get(this: void): RowFieldState<T>;
  /** Internal: the state the form started with, which the adapters hydrate with. The current one for a row added later. */
  readonly "~initial": (this: void) => RowFieldState<T>;
  /**
   * Calls `listener` after each commit that changed the array, its baseline or
   * this field's `touched`, so also when this state is the same. `get` then returns the
   * same object. Returns the function that unsubscribes.
   */
  subscribe(this: void, listener: () => void): () => void;
  /** Replaces the value as a user edit of the array. Does nothing when the row is gone. */
  readonly setValue: (this: void, value: T) => void;
  /** Sets `touched`, by default to true. A reset clears it. Does nothing when the row is gone. */
  readonly setTouched: (this: void, touched?: boolean) => void;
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

/** An item in the form's values or in its baseline. Undefined when that one doesn't have it. */
type ItemIn = (this: void, member: "values" | "baseline") => Item | undefined;

/** Where an array is written, which is a form's field or, for a nested array, a row's. */
type ArrayHandle = Pick<RowFieldHandle<unknown>, "setValue" | "subscribe">;

/** The form's field that the rows are in, at any depth. It takes what the internal handle does. */
interface RootHandle extends ArrayHandle {
  readonly key: string;
  readonly get: (this: void) => { readonly touched: boolean };
  readonly setTouched: (this: void, touched: boolean, cells: readonly Cell[]) => void;
}

/** The form around the rows, with the internal parts that its public type leaves out. */
export interface FormAround extends Pick<TransactionState<FormStateSnapshot<Item, unknown>>, "get" | "subscribe" | "beforeWrite"> {
  readonly field: (this: void, key: string) => RootHandle;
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

/**
 * Keeps the rows of every `each` field directly in `fields`. `field` returns
 * the handle of one. In a row, `root` is the form's field around it.
 */
export function createItemRows(fields: Fieldset, itemIn: ItemIn, field: (key: string) => RootHandle, form: FormAround): ItemRows;
export function createItemRows(fields: Fieldset, itemIn: ItemIn, field: (key: string) => ArrayHandle, form: FormAround, root: RootHandle): ItemRows;
export function createItemRows(
  fields: Fieldset,
  itemIn: ItemIn,
  field: (key: string) => ArrayHandle,
  form: FormAround,
  root?: RootHandle,
): ItemRows {
  const made = new Map<string, TrackedRows>();
  for (const [key, node] of Object.entries(fields)) {
    if (own(node, "~each")) {
      const array = field(key);
      // Only `each` fields have `~each`, and without a `root` the overload asked for handles that are one.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      made.set(key, createKeyedRows(node as EachField, itemIn, key, array, form, root ?? (array as RootHandle)));
    }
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

const itemOf = (list: RowList<Item> | undefined, row: Row): Item | undefined => list?.items[list.rows.indexOf(row)];

/**
 * Keeps the rows of the array at `key` of its `parent` in step with whoever writes to
 * it, as long as `track` gets each value first. Unlike `createArrayRows` it
 * reports no stale rows and has no `dispose`. The form holds the top-level
 * rows and each row those inside it, and they go away together.
 */
function createKeyedRows(
  each: EachField,
  parent: ItemIn,
  key: string,
  array: ArrayHandle,
  form: FormAround,
  root: RootHandle,
): TrackedRows {
  // The field's rows are what its `keyOf` takes.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const rows = createRows<Item>(each.keyOf as never);
  // By array, so a rollback or a reset that puts back an array puts back its rows.
  const lists = new WeakMap<object, RowList<Item>>();
  /** The first list tracked. */
  let first: RowList<Item> = none;
  /** The last list read, which stays once the row that the array is in is gone. */
  let last = first;
  // `track` has seen every array in either one.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const listIn = (member: "values" | "baseline") => lists.get(parent(member)?.[key] as object);
  const get = () => (last = listIn("values") ?? last);
  /** The list that `edit` is writing. */
  let written = first;

  /** Writes the list that `change` makes. */
  const edit = <A extends readonly unknown[]>(change: (list: RowList<Item>, ...args: A) => RowList<Item>) => (...args: A): void => {
    written = change(get(), ...args);
    array.setValue(written.items);
  };
  const set = edit(rows.set);

  /** The handles of one row's fields and the rows inside it. */
  const partsOf = memo(new WeakMap<Row, ItemRows & { readonly field: (name: string) => RowFieldHandle<unknown> }>(), (row) => {
    const item: ItemIn = (member) => itemOf(listIn(member), row);
    const started = itemOf(first, row);

    const field = memo(new Map<string, RowFieldHandle<unknown>>(), (name) => {
      // One for each field, since the function is the field's identity.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const cell = () => item("values");
      const isTouched = (state = form.get()) => cellsOf(state).includes(cell);
      const initial: RowFieldState<unknown> = { value: started?.[name], dirty: false, touched: false };
      // The last state read. A row can be gone before a late component hydrates with it, so its first one counts.
      let state = initial;
      const read = () => {
        const now = cell();
        if (now) {
          const value = now[name];
          const next = { value, dirty: !equalValues(value, item("baseline")?.[name]), touched: isTouched() };
          if (!sameEntries(next, state)) state = next;
        }
        return state;
      };
      return {
        key: name,
        get: read,
        "~initial": () => (started ? initial : read()),
        subscribe: (listener) =>
          form.subscribe((now, previous) => {
            if (
              !sameAt(now.values, previous.values, root.key) ||
              !sameAt(now.baseline, previous.baseline, root.key) ||
              isTouched(now) !== isTouched(previous)
            )
              listener();
          }),
        setValue(value) {
          const now = cell();
          if (now && !Object.is(now[name], value)) set(row, { ...now, [name]: value });
        },
        setTouched(on = true) {
          const cells = cellsOf(form.get());
          // The array keeps its own flag.
          if (cell() && isTouched() !== on) root.setTouched(root.get().touched, on ? [...cells, cell] : cells.filter((other) => other !== cell));
        },
      };
    });
    return { field, ...createItemRows(each.row, item, field, form, root) };
  });

  return {
    get,
    "~initial": () => first,
    "~track"(items) {
      if (lists.has(items)) return;
      // The form still has the previous array. An edit comes with its own rows, so they aren't matched by key.
      const list = written.items === items ? written : rows.replace(get(), items);
      // Before the rows inside, whose handles start with it.
      if (first === none) last = first = list;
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
    rows: (row, name) => partsOf(row).rows(name),
    insert: edit(rows.insert),
    set,
    remove: edit(rows.remove),
    move: edit(rows.move),
  };
}
