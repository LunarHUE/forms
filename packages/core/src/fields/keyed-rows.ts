import type { FormError, Many } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import { equalValues, own, sameEntries } from "../internal/equality.js";
import { type Cell, cellsOf, type FormStateSnapshot, listAt, sameFieldIn, sameState } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import type { TransactionState } from "../internal/transaction.js";
import { errorList } from "../internal/write.js";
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
  /** The field's errors, its validation issues first and then those `setErrors` put on it. Empty when there are none. */
  readonly errors: readonly FormError[];
}

/** One field of one row. It follows the row when the row moves. */
export interface RowFieldHandle<T> {
  readonly key: string;
  /** The field's current state. Once the row is gone, the last one this read, or else its first. */
  get(this: void): RowFieldState<T>;
  /** Internal: the state the form started with, which the adapters hydrate with. The current one for a row added later. */
  readonly "~initial": (this: void) => RowFieldState<T>;
  /**
   * Calls `listener` after each commit that changed the array, its baseline, its errors
   * or this field's `touched`, so also when this state is the same. `get` then returns the
   * same object. Returns the function that unsubscribes.
   */
  subscribe(this: void, listener: () => void): () => void;
  /** Replaces the value as a user edit of the array. Does nothing when the row is gone. */
  readonly setValue: (this: void, value: T) => void;
  /** Sets `touched`, by default to true. A reset clears it. Does nothing when the row is gone. */
  readonly setTouched: (this: void, touched?: boolean) => void;
  /**
   * Replaces the errors this put on the field before. An empty list clears them. The form keeps them
   * with the array's own errors, as copies with the field's current `path`, such as
   * `["members", 0, "name"]`. They follow the row, and go away when it is removed or
   * an edit changes this field. Does nothing when the row is gone.
   */
  readonly setErrors: (this: void, errors: Many<FormError>) => void;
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

/** Property names and row indexes from the root of the form. */
type ErrorPath = readonly (string | number)[];

/** Where an array is written, which is a form's field or, for a nested array, a row's. */
export interface ArrayHandle extends Pick<RowFieldHandle<unknown>, "setValue" | "subscribe"> {
  readonly setValue: (this: void, value: unknown, options?: WriteOptions) => void;
  /** Where the array is now. Only for one that is still in the form. */
  readonly "~path": (this: void) => ErrorPath;
}

/** An error that `setErrors` of a row's field made. */
interface PlacedError extends FormError {
  readonly path: ErrorPath;
}

/** One field of one row, as in `Cell`. */
export type Place = (this: void) => { readonly item: Item; readonly value: unknown; readonly path: ErrorPath } | undefined;

/** A form's field, which takes what the internal handle does. */
interface FormField extends Omit<ArrayHandle, "~path"> {
  readonly key: string;
  readonly setErrors: (this: void, errors: readonly FormError[]) => void;
  readonly get: (this: void) => { readonly touched: boolean };
  readonly setTouched: (this: void, touched: boolean, cells: readonly Cell[]) => void;
}

/** The form's field that the rows are in, at any depth. `keepErrors` makes it. */
export type RootHandle = FormField & ArrayHandle;

/** The form around the rows, with the internal parts that its public type leaves out. */
export interface FormAround extends Pick<TransactionState<FormStateSnapshot<Item, unknown>>, "get" | "run" | "subscribe" | "beforeWrite"> {
  readonly field: (this: void, key: string) => FormField;
}

/** The rows of one array, with what only this module and `withRows` use. */
export interface TrackedRows extends KeyedRows<Item> {
  readonly rows: (this: void, row: Row, key: string) => TrackedRows | undefined;
  /** As in `ItemRows`, for the array. */
  readonly "~track": (this: void, items: readonly Item[]) => void;
}

/** The rows of each array in one item, which is a form's values or a row's. */
interface ItemRows {
  /** The rows of the `each` field at `key`, or undefined when it isn't one. */
  readonly rows: (this: void, key: string) => TrackedRows | undefined;
  /**
   * Takes an item that is about to be written, and first the current one, and
   * matches the rows in it at any depth. Throws when two in one array have the same key.
   */
  readonly track: (this: void, item: Item) => void;
}

/** The handle of a row's field, as the form's own code sees it. */
export interface CellHandle extends RowFieldHandle<unknown>, Pick<ArrayHandle, "~path"> {
  readonly setValue: (this: void, value: unknown) => void;
  /** Where the field is, the same function on every read. `places` has it for the field's errors. */
  readonly "~cell": Place;
}

/** The row field of each error that is on one. It never changes, so it is still right after a rollback. */
export const places = new WeakMap<object, Place>();

const placed = (error: FormError, place: Place): FormError => {
  const copy = { ...error, path: place()?.path };
  places.set(copy, place);
  return copy;
};

// The record holds only lists of errors.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const errorsAt = (form: FormAround, key: string) => listAt(form.get().errors, key) as readonly PlacedError[];

/** Those that `setErrors` put there. The validation moves its own issues, which come first. */
const userErrorsAt = (form: FormAround, key: string) => errorsAt(form, key).slice(listAt(form.get().issues, key).length);

/**
 * Wraps the form's `each` field so that a write to it keeps the errors on fields of
 * its rows, each with its new path. An edit clears those of the fields it
 * changed, as for any field. A write that isn't one clears only those of removed rows.
 */
export const keepErrors = (field: FormField, form: FormAround): RootHandle => ({
  ...field,
  "~path": () => [field.key],
  setValue(value, options) {
    // One transaction, so nobody sees the new rows with the old paths.
    form.run(() => {
      const { values } = form.get();
      const held = userErrorsAt(form, field.key).map((error) => [error, places.get(error)?.()] as const);
      field.setValue(value, options);
      const edited = options?.edited !== false;
      if (form.get().values === values) return;
      field.setErrors(
        held.flatMap(([error, was]) => {
          const place = places.get(error);
          const now = place?.();
          if (edited ? !now || !Object.is(now.value, was?.value) : place && !now) return [];
          return !place || !now || sameEntries(now.path, error.path) ? error : placed(error, place);
        }),
      );
    });
  },
});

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
  const partsOf = memo(new WeakMap<Row, ItemRows & { readonly field: (name: string) => CellHandle }>(), (row) => {
    const item: ItemIn = (member) => itemOf(listIn(member), row);
    const started = itemOf(first, row);

    const field = memo(new Map<string, CellHandle>(), (name) => {
      // One for each field, since the function is the field's identity.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const cell: Place = () => {
        const now = item("values");
        return now && { item: now, value: now[name], path: path() };
      };
      const path = () => [...array["~path"](), get().rows.indexOf(row), name];
      const isTouched = (state = form.get()) => cellsOf(state).includes(cell);
      const initial: RowFieldState<unknown> = { value: started?.[name], dirty: false, touched: false, errors: [] };
      // The last state read. A row can be gone before a late component hydrates with it, so its first one counts.
      let state = initial;
      const read = () => {
        const now = cell();
        if (now) {
          const { value } = now;
          const next = {
            value,
            dirty: !equalValues(value, item("baseline")?.[name]),
            touched: isTouched(),
            errors: errorsAt(form, root.key).filter((error) => places.get(error) === cell),
          };
          if (!sameState(next, state)) state = next;
        }
        return state;
      };
      return {
        key: name,
        "~path": path,
        "~cell": cell,
        get: read,
        "~initial": () => (started ? initial : read()),
        subscribe: (listener) =>
          form.subscribe((now, previous) => {
            if (
              !sameFieldIn(now, previous, root.key, ["values", "baseline"]) ||
              isTouched(now) !== isTouched(previous)
            )
              listener();
          }),
        setValue(value) {
          const now = cell();
          if (now && !Object.is(now.value, value)) set(row, { ...now.item, [name]: value });
        },
        setTouched(on = true) {
          const cells = cellsOf(form.get());
          // The array keeps its own flag.
          if (cell() && isTouched() !== on) root.setTouched(root.get().touched, on ? [...cells, cell] : cells.filter((other) => other !== cell));
        },
        setErrors(errors) {
          if (cell()) root.setErrors([...userErrorsAt(form, root.key).filter((error) => places.get(error) !== cell), ...errorList(errors).map((error) => placed(error, cell))]);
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
