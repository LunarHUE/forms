import type { FormError, Many } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import { own } from "../internal/equality.js";
import { findRow } from "../internal/find-row.js";
import { type Cell, type CheckPart, emptyList, type ErrorWriter, type FormStateSnapshot } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import type { Rollback, TransactionState } from "../internal/transaction.js";
import { followed, type FollowedRows, keepFollowed, type RowsIn } from "../validation/follow-rows.js";
import type { WrapRowWrites } from "../validation/row-writes.js";
import type { DeepReadonly } from "../value.js";
import { under } from "./cells.js";
import type { EachField } from "./each.js";
import type { Field } from "./field.js";
import { type DefaultsArgs, type Fieldset, fieldsetDefaults, type FieldsetInput } from "./fieldset.js";
import type { MaskMembers } from "./mask.js";
import { errorsAt, type GroupKey, pathOf, scopedHandle } from "./nested-handles.js";
import { createRowTracker, indexOfRow, type Row, type RowList, type RowTracker } from "./rows.js";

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
export interface RowFieldHandle<T> extends MaskMembers {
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
 * gives two rows the same key throws and changes nothing. Each field's handle
 * also has `Extra`, such as the `handleBlur` of a form with timed checks.
 */
export interface KeyedRows<T, Extra = unknown> {
  /** The current items and their rows. Inside `run` this includes the writes so far. */
  get(this: void): RowList<T>;
  /** Internal: the rows the form started with, which the adapters hydrate with. Inside a row added later, those it was added with. */
  readonly "~initial": (this: void) => RowList<T>;
  /** Calls `listener` after each commit that changed the array, its flags or its errors. Returns the function that unsubscribes. */
  subscribe(this: void, listener: () => void): () => void;
  /** Returns the handle of one field of `row`, the same one on every call. */
  field<K extends keyof T & string>(this: void, row: Row, key: K): RowFieldHandle<T[K]> & Extra;
  /** Adds a new row. The index is clamped to the list. */
  insert(this: void, index: number, item: T): void;
  /** Replaces the item of `row`. Does nothing when the row is gone. */
  set(this: void, row: Row, item: T): void;
  /** Does nothing when the row is gone. */
  remove(this: void, row: Row): void;
  /** Moves `row` to the index it should end up at, clamped to the list. Does nothing when the row is gone. */
  move(this: void, row: Row, to: number): void;
}

/** What a row field's handle has besides, when `N` is a declared fieldset. */
export type RowNestedMembers<N, Extra = unknown> = N extends Field<unknown> ? unknown : { readonly field: RowFieldsetHandles<N, Extra> };

/** The handles in a fieldset of a row by name. */
type RowHandlesOf<F, Extra> = { readonly [K in keyof FieldsetInput<F> & string]: RowFieldHandle<FieldsetInput<F>[K]> & Extra & RowNestedMembers<F[K & keyof F], Extra> };

/** Returns the handle of a field in a fieldset of a row, the same one on every call. It follows the row. For a union of keys it is one of their handles. */
export type RowFieldsetHandles<F, Extra = unknown> = (<K extends keyof RowHandlesOf<F, Extra>>(this: void, key: K) => RowHandlesOf<F, Extra>[K]) & {
  /** Only a type, as in `FieldsetHandles`. */
  readonly "~handles"?: RowHandlesOf<F, Extra>;
};

/** What the rows of `F` have besides `KeyedRows`, whose type has only the values. */
export interface AppendRow<F extends Fieldset> {
  /**
   * Adds a row at the end, made from the defaults of its fields. `defaults`
   * replaces some of them, and is required when a field has none of its own.
   * A `defaultFactory` runs for each row. With `keyOf`, the key has to be new.
   * With timed checks the row shows no issues at first, as `fieldTiming` says.
   */
  append(this: void, ...defaults: DefaultsArgs<F>): void;
}

/** The `field` of rows with a fieldset in them. */
export interface FieldsetRows<F extends Fieldset, Extra = unknown> {
  /** Returns the handle of a fieldset of `row`, which has `field` for those in it. */
  field<K extends GroupKey<F>>(this: void, row: Row, key: K): RowFieldHandle<FieldsetInput<F>[K]> & Extra & RowNestedMembers<F[K], Extra>;
}

/** The names of the `each` fields directly in `F`. */
export type EachKey<F> = { [K in keyof F & string]: F[K] extends EachField ? K : never }[keyof F & string];

/** The rows of the `each` field `T`, such as `EachRows<typeof members>`. With `each` fields of its own a row also has `rows`. */
export type EachRows<T, Extra = unknown> = T extends EachField<infer F>
  ? // First, so that its `field` is tried before the plain one.
    ([GroupKey<F>] extends [never] ? unknown : FieldsetRows<F, Extra>) & KeyedRows<FieldsetInput<F>, Extra> & AppendRow<F> & ([EachKey<F>] extends [never] ? unknown : { readonly rows: NestedRows<F, Extra> })
  : never;

/**
 * Returns the rows of the `each` field at `key` inside `row`, the same object
 * on every call. They follow `row` when it moves. Once `row` is gone, they
 * stay as last read and writing to them does nothing.
 */
export type NestedRows<F extends Fieldset, Extra = unknown> = <K extends EachKey<F>>(this: void, row: Row, key: K) => EachRows<F[K], Extra>;

type Item = Readonly<Record<string, unknown>>;

type Snapshot = FormStateSnapshot<Item, unknown>;

/** An item in the values or the baseline of `state`, by default the form's current one. Undefined when that one doesn't have it. */
type ItemIn = (this: void, member: "values" | "baseline", state?: Snapshot) => Item | undefined;

/** Property names and row indexes from the root of the form. */
type ErrorPath = readonly (string | number)[];

/** Where an array is written, which is a form's field or, for a nested array, a row's. */
interface ArrayHandle extends Pick<RowFieldHandle<unknown>, "setValue" | "subscribe"> {
  readonly setValue: (this: void, value: unknown, options?: WriteOptions) => void;
  /** Where the array is in `state`, by default the form's current one. Only for one that is still there. */
  readonly "~path": (this: void, state?: Snapshot) => ErrorPath;
  /** Only in a row. `setValue` for the rows inside the array, whose writes aren't an edit of the whole of it. */
  readonly "~write"?: (this: void, value: unknown) => void;
}

/** A form's field, which takes what the internal handle does. */
interface FormField extends Omit<ArrayHandle, "~path"> {
  readonly key: string;
  readonly "~blur"?: (this: void, part: CheckPart) => void;
  /** Only with timed checks. Everything about new rows that wait for their checks is behind it, so other forms don't ship that. */
  readonly "~rows"?: WrapRowWrites;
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
export interface TrackedRows extends KeyedRows<Item>, FollowedRows {
  readonly append: (this: void, defaults?: object) => void;
  readonly rows: (this: void, row: Row, key: string) => TrackedRows | undefined;
  /** As in `ItemRows`, for the array. */
  readonly "~tracker": RowTracker<Item>;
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
interface CellHandle extends RowFieldHandle<unknown>, Pick<ArrayHandle, "~path"> {
  readonly setValue: (this: void, value: unknown) => void;
}

/**
 * Wraps the form's `each` field so that a write to it keeps the errors on fields of
 * its rows, each with its new path. An edit clears those of the fields it
 * changed, as for any field. A write that isn't one clears only those of removed rows.
 * `fields` are the form's, and `rows` its tracked ones.
 */
export const keepErrors = (field: FormField, form: FormAround, fields: Fieldset, rows: RowsIn): RootHandle => ({
  ...field,
  "~path": () => [field.key],
  setValue(value, options) {
    keepFollowed(form, fields, field.key, followed, findRow, rows, options?.edited !== false, () => { field.setValue(value, options); }, (errors) => { field.setErrors(errors, true); });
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
      for (const [key, rows] of made) rows["~tracker"].track(item[key] as readonly Item[], undo);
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
    array["~write"] ?? array.setValue,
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
  const { insert, set } = root["~rows"]?.(each.row, tracker, array["~path"]) ?? write;
  const listIn = (member: "values" | "baseline", state?: Snapshot) => tracker.listOf(parent(member, state)?.[key]);

  /** The handles of one row's fields and the rows inside it. */
  const partsOf = memo(new WeakMap<Row, ItemRows & { readonly field: (name: string) => CellHandle }>(), (row) => {
    const item: ItemIn = (member, state) => itemOf(listIn(member, state), row);
    const started = itemOf(first(), row);

    const field = memo(new Map<string, CellHandle>(), (name) => {
      const path = (state?: Snapshot) => [...array["~path"](state), indexOfRow(listIn("values", state)?.rows ?? emptyList, row), name];
      // One for each field, since the function is the field's identity.
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const cell: Cell = () => item("values");
      // The rows of an array in a row have their own fields, which have the errors inside it.
      const whole = own(own(each.row, name) ?? {}, "~each");
      const errorsIn = (state: Snapshot): readonly FormError[] => {
        const at = path(state);
        const found = under(errorsAt(state, root.key)).get(JSON.stringify(at)) ?? emptyList;
        return found.filter((error) => {
          if (!followed.has(error)) return false;
          const index = pathOf(error)[at.length];
          const items = item("values", state)?.[name];
          return !whole || index === undefined || !Array.isArray(items) || !own(items, index);
        });
      };
      const put = (value: unknown, store: typeof set) => {
        const now = item("values");
        if (now && !Object.is(now[name], value)) store(row, { ...now, [name]: value });
      };
      return {
        ...scopedHandle(
          name,
          own(each.row, name),
          {
            root,
            cell,
            has: (state) => !!item("values", state),
            at: (member, state) => item(member, state)?.[name],
            first: started?.[name],
            late: !started,
            path,
            errorsIn,
            tag(error, at) {
              const copy = { ...error, path: at };
              followed.add(copy);
              return copy;
            },
            // A row's fields take whole values.
            next: (_previous, value) => value,
            set: (change) => { put(change(item("values")?.[name]), set); },
          },
          form,
        ),
        "~write": (value: unknown) => { put(value, write.set); },
      };
    });
    return { field, ...createItemRows(each.row, item, field, form, root) };
  });

  return {
    get,
    "~initial": first,
    "~tracker": tracker,
    "~follow"(before, after, index) {
      const row = tracker.listOf(before)?.rows[index];
      const now = tracker.listOf(after);
      return row && now && [indexOfRow(now.rows, row), partsOf(row).rows];
    },
    subscribe: array.subscribe,
    field: (row, name) => partsOf(row).field(name),
    rows: (row, name) => partsOf(row).rows(name),
    append(defaults) {
      // `AppendRow` asked for every default that the row's fields lack.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      insert(get().items.length, fieldsetDefaults(each.row, defaults as DefaultsArgs<Fieldset>[0]));
    },
    ...write,
    insert,
    set,
  };
}
