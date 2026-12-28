import type { FormError, Many } from "../errors.js";
import { errorList } from "../internal/write.js";
import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import { hasOwn, valueAt } from "../internal/equality.js";
import { follow, keepFollowed } from "../validation/follow-rows.js";
import { createRowFinder } from "../internal/find-row.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { DeepReadonly, KeysOf, LeafValue } from "../value.js";
import { placeErrors, type CheckErrors, type SubmittedErrors } from "./place.js";

/** Property names and row indexes from the root of the form, as in a validation issue. */
export type RowErrorPath = readonly (string | number)[];

/** An error that can say where in its top-level field it belongs. */
export interface PathError extends FormError {
  readonly path?: readonly PropertyKey[];
}

/** True when `V` is one of the types in `Around`. */
type IsAround<V, Around extends readonly unknown[]> = Around extends readonly [infer Head, ...infer Rest]
  ? [V, Head] extends [Head, V]
    ? true
    : IsAround<V, Rest>
  : false;

/**
 * The dotted names of what is inside a value. `unknown` can hold anything, so
 * it takes any name. So does a type met again inside itself, as in a tree,
 * whose names never end. `Around` holds the types around the value.
 */
type NameIn<V, Around extends readonly unknown[] = []> = unknown extends V
  ? string
  : V extends LeafValue
    ? never
    : IsAround<V, Around> extends true
      ? string
      : V extends readonly (infer Item)[]
        ? NameAt<number, Item, [...Around, V]>
        : { [K in KeysOf<V>]-?: NameAt<K, V[K], [...Around, V]> }[KeysOf<V>];

type NameAt<K extends string | number, V, Around extends readonly unknown[]> = `${K}` | `${K}.${NameIn<V, Around>}`;

/** The dotted names of everything inside the top-level fields of `V`. */
type NestedName<V> = { [K in FormKey<V>]-?: `${K}.${NameIn<V[K]>}` }[FormKey<V>];

/**
 * `SubmittedErrors` that can also name a nested field, such as `"members.0.email"`.
 * An index is the row's place in the submitted input. TypeScript refuses a name
 * that `V` doesn't have, except inside `unknown` and recursive values.
 */
export type SubmittedRowErrors<V, E = PathError> = SubmittedErrors<V, E> & {
  readonly [Name in NestedName<V>]?: Many<E> | undefined;
};

/**
 * What `Errors` has to be for a `reject` that takes nested names. It is checked key by key, since
 * an interface isn't assignable to the index signatures that rows have in `SubmittedRowErrors`.
 */
export type CheckedRowErrors<Errors, V, E> = SubmittedErrors<V, E> & CheckErrors<Errors, SubmittedRowErrors<V, E>, CheckEntries<Errors, NestedName<V>, E>>;
type CheckEntries<Errors, Name, E> = {
  readonly [K in keyof Errors as string extends K ? K : K extends Name ? K : never]?: Many<E> | undefined;
};

/** Errors that weren't put on the form. `name` is always the one that was given. */
export type UnappliedRowErrors<E = PathError> =
  /** The field is at `path` now, and no longer holds the submitted value. */
  | { readonly name: string; readonly reason: "changed"; readonly path: RowErrorPath; readonly errors: readonly E[] }
  | {
      readonly name: string;
      /**
       * - `removed`: no current row has the submitted row's key.
       * - `ambiguous`: the row changed or moved, and its key doesn't tell which one it is.
       * - `unknown`: the form has no such field, or the submitted array no such row.
       */
      readonly reason: "removed" | "ambiguous" | "unknown";
      readonly errors: readonly E[];
    };

/** Where the errors of one `placeRowErrors` call went. Top-level names come first, then nested ones, each in the order they were given. */
export interface RowErrorPlacement<E = PathError> {
  /** `path` is where the field is now, so its row index can differ from the one in `name`. */
  readonly applied: readonly { readonly name: string; readonly path: RowErrorPath }[];
  readonly unapplied: readonly UnappliedRowErrors<E>[];
}

/**
 * `placeErrors` for a form with rows or nested groups. It also takes dotted
 * names, and an error of a row follows the row to where it is now. `fields`
 * says which names exist and how `each` tells its rows apart.
 *
 * Indexes and values are the submitted input's, before any schema transform.
 * If a server gets the rows in another order or leaves some out, translate
 * its indexes first. An edit elsewhere in the row doesn't matter, only one to
 * the named field itself.
 *
 * Rows match by `keyOf`. Without it only a row object that is still the same
 * one matches, so editing any field of a row makes its errors `ambiguous`.
 * A row object that is still at its submitted index matches even if its key repeats.
 *
 * The form keeps errors by top-level field. A nested error goes on the one it
 * is in, as a copy with its current `path`. All of them land in one commit and
 * replace the user errors of each top-level field that gets any. An edit
 * anywhere in that field clears them again, unless the form's state went
 * through `keepRowErrors`. Top-level names go through `placeErrors` and get no
 * `path`.
 *
 * A function apart from `placeErrors`, so a form without rows doesn't ship it.
 *
 * ```ts
 * createSubmissionEngine({
 *   ...hooks,
 *   place: (input: Values, errors: SubmittedRowErrors<Values>) => placeRowErrors(form, fields, input, errors),
 * });
 * // In the handler
 * reject({ "members.0.email": { message: "Taken" } });
 * ```
 */
export function placeRowErrors<F extends Fieldset, E extends PathError = PathError>(
  form: Pick<FormState<NoInfer<FieldsetInput<F>>, E>, "get" | "run" | "setErrors">,
  fields: F,
  input: NoInfer<FieldsetInput<F>> | DeepReadonly<NoInfer<FieldsetInput<F>>>,
  errors: SubmittedRowErrors<NoInfer<FieldsetInput<F>>, NoInfer<E>>,
  /** Gets each nested error put on the form, for `keepRowErrors`. */
  nested?: { add(error: PathError): void },
): RowErrorPlacement<E>;
// The signature above ties the names to the fields. In here they are the strings the server sent.
export function placeRowErrors<E extends PathError>(
  form: Pick<FormState<Record<string, unknown>, E>, "get" | "run" | "setErrors">,
  fields: Fieldset,
  input: Readonly<Record<string, unknown>>,
  errors: Readonly<Record<string, Many<E> | undefined>>,
  nested?: { add(error: PathError): void },
): RowErrorPlacement<E> {
  return form.run(() => {
    const { values } = form.get();
    const isNested = (name: string) => name.includes(".") && !hasOwn(input, name) && !hasOwn(values, name);
    const entries = Object.entries(errors);
    const top = placeErrors(form, input, Object.fromEntries(entries.filter(([name]) => !isNested(name))));

    const applied: { name: string; path: RowErrorPath }[] = top.applied.map((name) => ({ name, path: [name] }));
    const unapplied: UnappliedRowErrors<E>[] = top.unapplied.map((entry) =>
      entry.reason === "changed" ? { ...entry, path: [entry.name] } : entry,
    );
    // The new user errors of each top-level field that gets a nested one.
    const lists = new Map<string, E[]>();
    const findRow = createRowFinder();
    for (const [name, entry] of entries) {
      if (entry === undefined || !isNested(name)) continue;
      const list = errorList(entry);
      if (list.length === 0) continue;
      const from = name.split(".");
      // Finds the field that was at `from` in `input` in the current values. Lookups between the same two share `findRow`.
      const path = follow(fields, from, input, values, findRow);
      if (typeof path === "string") unapplied.push({ name, reason: path, errors: list });
      else if (!Object.is(from.reduce(valueAt, input), path.reduce(valueAt, values))) unapplied.push({ name, reason: "changed", path, errors: list });
      else {
        const key = String(path[0]);
        // Errors for the whole field, such as "Too many members", stay in front.
        let placed = lists.get(key);
        // Later errors are pushed onto this list, so it has to be a copy of the caller's.
        if (!placed) lists.set(key, (placed = top.applied.includes(key) ? [...errorList(errors[key] ?? [])] : []));
        for (const error of list) {
          const copy = { ...error, path };
          placed.push(copy);
          nested?.add(copy);
        }
        applied.push({ name, path });
      }
    }
    for (const [key, list] of lists) form.setErrors(key, list);
    return { applied, unapplied };
  });
}

/**
 * Wraps a form's state so that an edit of a top-level field keeps the errors
 * in `nested` whose own field still holds the same value. `placeRowErrors`
 * puts them there. An error of a row follows it to its new index, found as in
 * `placeRowErrors`. One whose field changed goes away, and so does one whose
 * row was removed or can't be told from another.
 *
 * A write that isn't an edit also keeps the errors of changed values, as it
 * does for all user errors. The other user errors stay as they were without
 * this. If the state tracks rows, wrap what that returns.
 */
export function keepRowErrors<V>(state: FormState<V>, fields: Fieldset, nested: WeakSet<object>, tracked?: (key: string) => unknown): FormState<V>;
// In here the keys are plain strings, as in `placeRowErrors`.
export function keepRowErrors(
  state: FormState<Record<string, unknown>, PathError>,
  fields: Fieldset,
  nested: WeakSet<object>,
  /** True for a field whose tracked rows keep its errors themselves. */
  tracked?: (key: string) => unknown,
): typeof state {
  return {
    ...state,
    setValue(key, value, options) {
      const write = () => { state.setValue(key, value, options); };
      if (tracked?.(key)) write();
      else keepFollowed(state, fields, key, nested, createRowFinder(), undefined, options?.edited !== false, write, (errors) => { state.setErrors(key, errors); });
    },
  };
}
