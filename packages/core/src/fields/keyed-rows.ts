import type { FormError, Many } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import { equalValues, own, sameAt, sameEntries } from "../internal/equality.js";
import { type Cell, cellsOf, type ErrorWriter, type FormStateSnapshot, listAt, sameState } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import type { Rollback, TransactionState } from "../internal/transaction.js";
import { errorList } from "../internal/write.js";
import type { DeepReadonly } from "../value.js";
import type { EachField } from "./each.js";
import type { Fieldset, FieldsetInput } from "./fieldset.js";
import { createRowTracker, indexOfRow, type Row, type RowList } from "./rows.js";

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
   * Calls `listener` after each commit that changed this field's state. An edit of
   * another field or row, or a move, isn't one. Neither is the row's removal, after
   * which the state stays. Returns the function that unsubscribes.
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

type Snapshot = FormStateSnapshot<Item, unknown>;

/** An item in the values or the baseline of `state`, by default the form's current one. Undefined when that one doesn't have it. */
type ItemIn = (this: void, member: "values" | "baseline", state?: Snapshot) => Item | undefined;

/** Property names and row indexes from the root of the form. */
type ErrorPath = readonly (string | number)[];

/** Where an array is written, which is a form's field or, for a nested array, a row's. */
interface ArrayHandle extends Pick<RowFieldHandle<unknown>, "setValue" | "subscribe"> {
  readonly setValue: (this: void, value: unknown, options?: WriteOptions) => void;
  /** Where the array is now. Only for one that is still in the form. */
  readonly "~path": (this: void) => ErrorPath;
}

/** An error attached to a row field, with its current path from the form root. */
interface PlacedError extends FormError {
  readonly path: ErrorPath;
}

/** One field of one row, as in `Cell`. */
export type Place = (this: void) => { readonly item: Item; readonly value: unknown; readonly path: ErrorPath } | undefined;

/** A form's field, which takes what the internal handle does. */
interface FormField extends Omit<ArrayHandle, "~path"> {
  readonly key: string;
  readonly setErrors: (this: void, errors: readonly FormError[], writer?: ErrorWriter) => void;
  readonly get: (this: void) => { readonly touched: boolean };
  readonly setTouched: (this: void, touched: boolean, cells: readonly Cell[]) => void;
}

/** The form's field that the rows are in, at any depth. `keepErrors` makes it. */
export type RootHandle = FormField & ArrayHandle;

/** The form around the rows, with the internal parts that its public type leaves out. */
export interface FormAround extends Pick<TransactionState<Snapshot>, "get" | "run" | "subscribe" | "beforeWrite"> {
  readonly field: (this: void, key: string) => FormField;
}

/** The rows of one array, with what only this module and `withRows` use. */
export interface TrackedRows extends KeyedRows<Item> {
  readonly rows: (this: void, row: Row, key: string) => TrackedRows | undefined;
  /** As in `ItemRows`, for the array. */
  readonly "~track": (this: void, items: readonly Item[], undo?: Rollback) => void;
}

/** The rows of each array in one item, which is a form's values or a row's. */
interface ItemRows {
  /** The rows of the `each` field at `key`, or undefined when it isn't one. */
  readonly rows: (this: void, key: string) => TrackedRows | undefined;
  /**
   * Takes an item that is about to be written, and first the current one, and
   * matches the rows in it at any depth. Throws when two in one array have the same key.
   */
  readonly track: (this: void, item: Item, undo?: Rollback) => void;
}

/** The handle of a row's field, as the form's own code sees it. */
export interface CellHandle extends RowFieldHandle<unknown>, Pick<ArrayHandle, "~path"> {
  readonly setValue: (this: void, value: unknown) => void;
  /** Where the field is, the same function on every read. `places` has it for the field's errors. */
  readonly "~cell": Place;
}

/** The row field of each error that is on one. It never changes, so it is still right after a rollback. */
export const places = new WeakMap<object, Place>();

const placed = (error: FormError, place: Place, path = place()?.path): FormError => {
  const copy = { ...error, path };
  places.set(copy, place);
  return copy;
};

// The record holds only lists of errors.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const errorsAt = (state: Snapshot, key: string) => listAt(state.errors, key) as readonly PlacedError[];

// Every subscribed cell reads the same immutable list. Group it once per snapshot.
export const byCell = /* @__PURE__ */ memo(new WeakMap<readonly FormError[], Map<Place, FormError[]>>(), (errors: readonly FormError[]) => {
  const groups = new Map<Place, FormError[]>();
  for (const error of errors) {
    const cell = places.get(error);
    if (!cell) continue;
    const list = groups.get(cell);
    if (list) list.push(error);
    else groups.set(cell, [error]);
  }
  return groups;
});

/** Those that `setErrors` put there. The validation moves its own issues, which come first. */
const userErrorsAt = (form: FormAround, key: string) => errorsAt(form.get(), key).slice(listAt(form.get().issues, key).length);

/** A group inside a row has one handle, but rejection can name a field within it. */
function leaf(value: unknown, tail: ErrorPath): unknown {
  for (const key of tail) value = typeof value === "object" && value !== null ? own(value, key) : undefined;
  return value;
}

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
          if (!place) return edited ? [] : error;
          if (!now || !was) return [];
          const tail = error.path.slice(was.path.length);
          if (edited && !Object.is(leaf(now.value, tail), leaf(was.value, tail))) return [];
          return sameEntries(now.path, was.path) ? error : placed(error, place, [...now.path, ...tail]);
        }),
        true,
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
    track(item, undo) {
      // An `each` field's value is an array.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      for (const [key, rows] of made) rows["~track"](item[key] as readonly Item[], undo);
    },
  };
}

const itemOf = (list: RowList<Item> | undefined, row: Row): Item | undefined => list?.items[indexOfRow(list.rows, row)];

/**
 * Keeps the rows of the array at `key` of its `parent` in step with whoever writes to
 * it, as long as `track` gets each value first. It has no `dispose`. The form
 * holds the top-level rows and each row those inside it, and they go away together.
 */
function createKeyedRows(
  each: EachField,
  parent: ItemIn,
  key: string,
  array: ArrayHandle,
  form: FormAround,
  root: RootHandle,
): TrackedRows {
  const holdsRows = Object.values(each.row).some((node) => own(node, "~each"));
  const tracker = createRowTracker<Item>(
    // The field's rows are what its `keyOf` takes.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    each.keyOf as never,
    () => parent("values")?.[key],
    array.setValue,
    (list, before, undo) => {
      if (!holdsRows) return;
      for (const [index, row] of list.rows.entries()) {
        const item = list.items[index];
        // The arrays in an item that was there before are tracked.
        if (item && item !== itemOf(before, row)) partsOf(row).track(item, undo);
      }
    },
  );
  const { get, first, write } = tracker;
  const listIn = (member: "values" | "baseline", state?: Snapshot) => tracker.listOf(parent(member, state)?.[key]);

  /** The handles of one row's fields and the rows inside it. */
  const partsOf = memo(new WeakMap<Row, ItemRows & { readonly field: (name: string) => CellHandle }>(), (row) => {
    const item: ItemIn = (member, state) => itemOf(listIn(member, state), row);
    const started = itemOf(first(), row);

    const field = memo(new Map<string, CellHandle>(), (name) => {
      // One for each field, since the function is the field's identity.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const cell: Place = () => {
        const now = item("values");
        return now && { item: now, value: now[name], path: path() };
      };
      const path = () => [...array["~path"](), indexOfRow(get().rows, row), name];
      const isTouched = (state = form.get()) => cellsOf(state).includes(cell);
      const errorsIn = (state: Snapshot) => byCell(errorsAt(state, root.key)).get(cell) ?? [];
      const isOwn = (error: object) => places.get(error) === cell;
      /** Whether this field differs between two states. It runs for every listener on every commit, so it makes no state. */
      const differs = (now: Snapshot, previous: Snapshot): boolean => {
        if (isTouched(now) !== isTouched(previous)) return true;
        const sameErrors = sameAt(now.errors, previous.errors, root.key);
        if (sameErrors && sameAt(now.values, previous.values, root.key) && sameAt(now.baseline, previous.baseline, root.key)) return false;
        const [is, was] = [item("values", now), item("values", previous)];
        if (!is) return false;
        if (!was || !Object.is(is[name], was[name])) return true;
        const [base, old] = [item("baseline", now)?.[name], item("baseline", previous)?.[name]];
        if (!Object.is(base, old) && equalValues(is[name], base) !== equalValues(is[name], old)) return true;
        return !sameErrors && !sameEntries(errorsIn(now), errorsIn(previous));
      };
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
            errors: errorsIn(form.get()),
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
            if (differs(now, previous)) listener();
          }),
        setValue(value) {
          const now = cell();
          if (now && !Object.is(now.value, value)) write.set(row, { ...now.item, [name]: value });
        },
        setTouched(on = true) {
          const cells = cellsOf(form.get());
          // The array keeps its own flag.
          if (cell() && isTouched() !== on) root.setTouched(root.get().touched, on ? [...cells, cell] : cells.filter((other) => other !== cell));
        },
        setErrors(errors) {
          if (cell()) root.setErrors([...userErrorsAt(form, root.key).filter((error) => !isOwn(error)), ...errorList(errors).map((error) => placed(error, cell))], isOwn);
        },
      };
    });
    return { field, ...createItemRows(each.row, item, field, form, root) };
  });

  return {
    get,
    "~initial": first,
    "~track": tracker.track,
    subscribe: array.subscribe,
    field: (row, name) => partsOf(row).field(name),
    rows: (row, name) => partsOf(row).rows(name),
    insert: write.insert,
    set: write.set,
    remove: write.remove,
    move: write.move,
  };
}

/**
 * Finds the deepest row or row field that `path` leads to. `rows` are those of
 * the array that `path` is in up to segment `at`, and `array` tells where that is,
 * or undefined once a row around it is gone.
 */
export function findPlace(rows: TrackedRows, array: () => Pick<NonNullable<ReturnType<Place>>, "path"> | undefined, path: readonly PropertyKey[], at: number): Place | undefined {
  const row = rows.get().rows[Number(path[at])];
  if (!row) return undefined;
  if (path.length === at + 1) {
    return () => {
      const around = array();
      // `rows` still has its last list then.
      if (!around) return undefined;
      const { items, rows: list } = rows.get();
      const index = list.indexOf(row);
      const item = items[index];
      return item && { item, value: item, path: [...around.path, index] };
    };
  }
  const name = String(path[at + 1]);
  // The handles of a row's fields have what `CellHandle` adds, which their public type leaves out.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const field = rows.field(row, name as never) as unknown as CellHandle;
  const inner = rows.rows(row, name);
  return (inner && findPlace(inner, field["~cell"], path, at + 2)) ?? field["~cell"];
}
