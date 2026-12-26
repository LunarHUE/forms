import type { FormError, Many } from "../errors.js";
import type { EachField } from "../fields/each.js";
import type { Field } from "../fields/field.js";
import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import { hasOwn, own } from "../internal/equality.js";
import { createRowFinder } from "../internal/find-row.js";
import { listAt, type FormKey, type FormState } from "../internal/form-state.js";
import type { DeepReadonly } from "../value.js";
import { placeErrors, type SubmittedErrors } from "./place.js";

/** Property names and row indexes from the root of the form, as in a validation issue. */
export type RowErrorPath = readonly (string | number)[];

/** An error that can say where in its top-level field it belongs. */
export interface PathError extends FormError {
  readonly path?: readonly PropertyKey[];
}

/** `SubmittedErrors` that can also name a nested field, such as `"members.0.email"`. An index is the row's place in the submitted input. */
export type SubmittedRowErrors<V, E = PathError> = SubmittedErrors<V, E> & {
  readonly [Name in `${FormKey<V>}.${string}`]?: Many<E> | undefined;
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

type Target = { readonly path: RowErrorPath; readonly changed: boolean } | "removed" | "ambiguous" | "unknown";

const isField = (node: Field<unknown> | Fieldset): node is Field<unknown> => own(node, "~field") === true;
const isEachField = (field: Field<unknown>): field is EachField => own(field, "~each") === true;

const isList = <E>(errors: Many<E>): errors is readonly E[] => Array.isArray(errors);
const listOf = <E>(errors: Many<E>): readonly E[] => (isList(errors) ? errors : [errors]);

/** The value at `key`, or undefined when an edit left no object to read it from. */
const read = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? own(value, key) : undefined);

/** Finds the field that was at `from` in `input` in the current `values`. Lookups between the same two can share `findRow`. */
function locate(fields: Fieldset, input: unknown, values: unknown, from: readonly string[], findRow: ReturnType<typeof createRowFinder>): Target {
  const path: (string | number)[] = [];
  let node: Field<unknown> | Fieldset = fields;
  let submitted = input;
  let current = values;
  for (const segment of from) {
    if (!isField(node)) {
      const child: Field<unknown> | Fieldset | undefined = hasOwn(node, segment) ? node[segment] : undefined;
      if (!child) return "unknown";
      node = child;
      path.push(segment);
      submitted = read(submitted, segment);
      current = read(current, segment);
    } else {
      // `length` is an own key too, so look for digits.
      if (!isEachField(node) || !Array.isArray(submitted) || !/^\d+$/.test(segment) || !hasOwn(submitted, segment)) return "unknown";
      const at = findRow(submitted, Array.isArray(current) ? current : [], Number(segment), node.keyOf);
      if (at === undefined) return "ambiguous";
      // Without `keyOf` an edited row looks the same as a removed one.
      if (at < 0) return node.keyOf ? "removed" : "ambiguous";
      node = node.row;
      path.push(at);
      submitted = read(submitted, segment);
      current = read(current, String(at));
    }
  }
  return { path, changed: !Object.is(submitted, current) };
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
  nested?: WeakSet<object>,
): RowErrorPlacement<E>;
// The signature above ties the names to the fields. In here they are the strings the server sent.
export function placeRowErrors<E extends PathError>(
  form: Pick<FormState<Record<string, unknown>, E>, "get" | "run" | "setErrors">,
  fields: Fieldset,
  input: Readonly<Record<string, unknown>>,
  errors: Readonly<Record<string, Many<E> | undefined>>,
  nested?: WeakSet<object>,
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
      const list = listOf(entry);
      if (list.length === 0) continue;
      const target = locate(fields, input, values, name.split("."), findRow);
      if (typeof target === "string") unapplied.push({ name, reason: target, errors: list });
      else if (target.changed) unapplied.push({ name, reason: "changed", path: target.path, errors: list });
      else {
        const { path } = target;
        const key = String(path[0]);
        // Errors for the whole field, such as "Too many members", stay in front.
        let placed = lists.get(key);
        // Later errors are pushed onto this list, so it has to be a copy of the caller's.
        if (!placed) lists.set(key, (placed = top.applied.includes(key) ? [...listOf(errors[key] ?? [])] : []));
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
 * this. If the state tracks rows, wrap what that returns. `onMove` gets each
 * error that is replaced by a copy with its new path.
 */
export function keepRowErrors<V>(
  state: FormState<V>,
  fields: Fieldset,
  nested: WeakSet<object>,
  onMove?: (from: object, to: object) => void,
): FormState<V>;
// In here the keys are plain strings, as in `placeRowErrors`.
export function keepRowErrors(
  state: FormState<Record<string, unknown>, PathError>,
  fields: Fieldset,
  nested: WeakSet<object>,
  onMove?: (from: object, to: object) => void,
): typeof state {
  const userErrors = (key: string): readonly PathError[] => {
    const { errors, issues } = state.get();
    // The record holds only lists of this state's errors.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return listAt(errors, key).slice(listAt(issues, key).length) as readonly PathError[];
  };
  return {
    ...state,
    setValue(key, value, options) {
      const { values: before } = state.get();
      const errors = userErrors(key);
      if (Object.is(own(before, key), value) || !errors.some((error) => nested.has(error))) {
        state.setValue(key, value, options);
        return;
      }
      const edited = options?.edited !== false;
      state.run(() => {
        // `fieldRows` would move these too. Not before an edit, because its rows
        // expect their own write to be the next one.
        if (!edited) state.setErrors(key, errors.filter((error) => !nested.has(error)));
        state.setValue(key, value, options);
        const { values } = state.get();
        const findRow = createRowFinder();
        const kept = errors.flatMap((error): readonly PathError[] => {
          const { path = [] } = error;
          if (!nested.has(error)) return [];
          const target = locate(fields, before, values, path.map(String), findRow);
          if (typeof target === "string" || (edited && target.changed)) return [];
          if (target.path.every((segment, index) => segment === path[index])) return [error];
          const moved = { ...error, path: target.path };
          nested.add(moved);
          onMove?.(error, moved);
          return [moved];
        });
        state.setErrors(key, [...userErrors(key), ...kept]);
      });
    },
  };
}
