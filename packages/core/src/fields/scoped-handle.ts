import type { FormError, Many } from "../errors.js";
import type { WriteOptions } from "../handle.js";
import { equalValues, own, sameAt, sameEntries } from "../internal/equality.js";
import type { StateHandle } from "../internal/field-handle.js";
import { type Cell, cellsOf, type CheckPart, type ErrorWriter, type FormStateSnapshot, listAt, sameState } from "../internal/form-state.js";
import type { TransactionState } from "../internal/transaction.js";
import { errorList } from "../internal/write.js";
import type { Field } from "./field.js";
import { isNested, nestingKey } from "./nesting.js";

export type Snapshot = FormStateSnapshot<Readonly<Record<string, unknown>>, unknown>;

/** Property names and row indexes from the root of the form. */
export type ErrorPath = readonly (string | number)[];

type Loose = ReturnType<StateHandle<unknown>["get"]>;

/** The form's top-level field that everything in a fieldset is stored in. */
export interface RootField {
  readonly key: string;
  readonly get: (this: void) => { readonly touched: boolean };
  readonly setValue: (this: void, value: unknown, options?: WriteOptions & { readonly replace?: boolean }) => void;
  readonly setTouched: (this: void, touched: boolean, cells: readonly Cell[]) => void;
  readonly setErrors: (this: void, errors: readonly FormError[], writer?: ErrorWriter) => void;
  /** Only with timed checks. Gives a field inside it that lost focus its first check. */
  readonly "~blur"?: (this: void, part: CheckPart) => void;
}

export type FormAround = Pick<TransactionState<Snapshot>, "get" | "run" | "subscribe">;

/** Where a field is, whether in a row or in a fieldset at any depth. */
export interface FieldScope {
  readonly root: RootField;
  /** The field's identity. It returns undefined once the row around it is gone. */
  readonly cell: Cell;
  /** False when `state` doesn't have the row around it. */
  readonly has: (this: void, state: Snapshot) => boolean;
  /** Its value in `state`. */
  readonly at: (this: void, member: "values" | "baseline", state: Snapshot) => unknown;
  /** Its value when the form started. */
  readonly first: unknown;
  /** True in a row added later, which has no `first`. */
  readonly late?: boolean;
  /** Its current path. The length never changes. */
  readonly path: (this: void) => ErrorPath;
  /** The errors on it and in it. */
  readonly errorsIn: (this: void, state: Snapshot) => readonly FormError[];
  /** A copy of `error` at `path`. */
  readonly tag: (this: void, error: FormError, path: ErrorPath) => FormError;
  /** Writes what `change` makes of its value. `inside` leads from it to the part that changes. */
  readonly set: (this: void, change: (value: unknown) => unknown, options: WriteOptions | undefined, inside: readonly string[]) => void;
  /** What `setValue(value, options)` leaves in a field that has `previous`. */
  readonly next: (this: void, previous: unknown, value: unknown, options?: WriteOptions & { readonly replace?: boolean }) => unknown;
  /** True inside a `run` that may still roll back. The fields of rows don't tell. */
  readonly open?: (this: void) => boolean;
}

// The record holds only lists of errors.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const errorsAt = (state: Snapshot, key: string) => listAt(state.errors, key) as readonly FormError[];

/** Those that `setErrors` put there. The validation moves its own issues, which come first. */
export const userErrorsAt = (state: Snapshot, key: string) => errorsAt(state, key).slice(listAt(state.issues, key).length);

/** The path that a validation, `reject` or a nested `setErrors` gave an error. */
export const pathOf = (error: object): ErrorPath => {
  const path = own(error, "path");
  return Array.isArray(path) ? path : [];
};

/** The value at `key` of `group`, which may be missing or not an object. */
export const valueAt = (group: unknown, key: string | number): unknown => (typeof group === "object" && group ? own(group, key) : undefined);

/** Makes the handle of the field that `scope` is about. `node` is its declaration, which brings the nesting when it is a `fieldset()`. */
export function scopedHandle(key: string, node: unknown, scope: FieldScope, form: FormAround) {
  const { root, cell, has, at, errorsIn, set } = scope;
  /** Whether an error is on the field or in it, now. Also what tells the errors it wrote from a rejection's. */
  // An error is an object of the list it is in.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const holds = (error: object) => errorsIn(form.get()).includes(error as FormError);
  const isTouched = (state: Snapshot) => cellsOf(state).includes(cell);
  const isDirty = (state: Snapshot) => !equalValues(at("values", state), at("baseline", state));

  // As in `createFieldHandles`, only for identity. Once the row around it is gone, `settled` is the last state.
  const initial: Loose = { value: scope.first, dirty: false, touched: false, errors: [] };
  let settled = initial;
  let draft = initial;
  const get = (): Loose => {
    const state = form.get();
    if (!has(state)) return settled;
    const now = { value: at("values", state), dirty: isDirty(state), touched: isTouched(state), errors: errorsIn(state) };
    draft = [settled, draft, initial].find((old) => sameState(old, now)) ?? now;
    if (!scope.open?.()) settled = draft;
    return draft;
  };

  const setTouched = (touched = true) => {
    const cells = cellsOf(form.get());
    // The array or fieldset around it keeps its own flag.
    if (cell() && cells.includes(cell) !== touched) root.setTouched(root.get().touched, touched ? [...cells, cell] : cells.filter((other) => other !== cell));
  };
  const blur = root["~blur"];

  const handle = {
    key,
    get,
    "~initial": () => (scope.late ? get() : initial),
    subscribe: (listener: () => void) =>
      // It runs for every listener on every commit, so it makes no state.
      form.subscribe((now, previous) => {
        const changed = (read: (state: Snapshot) => unknown) => !Object.is(read(now), read(previous));
        if (
          has(now) &&
          (changed(has) ||
            changed((state) => at("values", state)) ||
            changed(isTouched) ||
            // Only a new baseline can change it then, so most commits compare no contents.
            (changed((state) => at("baseline", state)) && changed(isDirty)) ||
            (!sameAt(now.errors, previous.errors, root.key) && !sameEntries(errorsIn(now), errorsIn(previous))))
        ) listener();
      }),
    setValue(value: unknown, options?: WriteOptions & { readonly replace?: boolean }) {
      set((previous) => scope.next(previous, value, options), options, []);
    },
    setTouched,
    ...(blur && {
      handleBlur() {
        form.run(() => {
          setTouched();
          // The scope is one object for each field, and follows its row.
          if (cell()) blur(scope);
        });
      },
    }),
    setErrors(errors: Many<FormError>) {
      if (cell()) root.setErrors([...userErrorsAt(form.get(), root.key).filter((error) => !holds(error)), ...errorList(errors).map((error) => scope.tag(error, scope.path()))], holds);
    },
    ...(isNested(node) && node[nestingKey].members(node, scope, form)),
  };
  // A declaration is a field or a group, which has no `~mask`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  (node as Field<unknown> | undefined)?.["~mask"]?.(handle);
  return handle;
}
