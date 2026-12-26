import type { FormError } from "../errors.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { type CellHandle, type Place, places, type TrackedRows } from "../fields/keyed-rows.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { ConfigOption, ExtendedDefinition } from "./extension.js";
import { checkWith } from "./headless.js";
import type { ValidationHooks } from "./with-engine.js";
import type { FieldsConfig, FieldsOption } from "./with-fields.js";
import { checkOutput, type FieldsetError, type OutputConfig } from "./with-output.js";
import type { RowsDefine, RowsDefinition } from "./with-rows.js";

/** A definition whose forms have `rows`, and whose `onSubmit` takes the output of its fields. */
export interface ValidatedDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result>
  extends ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetOutput<F>, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": RowsDefinition<Options, F, Props, Result>["~mount"];
}

/** A define function that needs `fields`, gives its forms `rows` and `onSubmit` the output of the checks on every submit. */
export type ValidatedDefine<Options extends ConfigOption> = <F extends Fieldset, Props = undefined, Result = undefined>(
  config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
) => ValidatedDefinition<Options, F, Props, Result>;

type Values = Record<string, unknown>;
type RowsOf = (this: void, key: string) => TrackedRows | undefined;

/** The `rows` of each form, by the form's `get`. */
const formRows = new WeakMap<object, RowsOf>();

/** The error at a place, with `rest` after the place's own path. */
function placed(error: FormError, place: Place, now: NonNullable<ReturnType<Place>>, rest: readonly PropertyKey[]): FieldsetError {
  const copy = { ...error, path: [...now.path, ...rest] };
  places.set(copy, place);
  return copy;
}

/**
 * Finds the deepest row or row field that `path` leads to. `rows` are those of
 * the array that `path` is in up to segment `at`, and `array` tells where that is,
 * or undefined once a row around it is gone.
 */
function findPlace(rows: TrackedRows, array: () => Pick<NonNullable<ReturnType<Place>>, "path"> | undefined, path: readonly PropertyKey[], at: number): Place | undefined {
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

/** Checks the fields on every submit, and keeps the issues on their rows between submits. */
function validation(fields: Fieldset): ValidationHooks<Values>["~validation"] {
  return {
    wrapState: (state) => ({
      ...state,
      setValue(key, value, options) {
        // One transaction, so nobody sees the new rows with the old paths.
        state.run(() => {
          // Only `checkOutput` and this put issues on the form.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const issues = listAt(state.get().issues, key) as readonly FieldsetError[];
          const held = issues.map((error) => {
            const place = places.get(error);
            return { error, place, depth: place?.()?.path.length };
          });
          state.setValue(key, value, options);
          const next = held.flatMap(({ error, place, depth }) => {
            // An error of the array itself, or of a field without rows.
            if (!place) return error;
            const now = place();
            if (!now) return [];
            const { path = [] } = error;
            return now.path.every((segment, at) => segment === path[at]) ? error : placed(error, place, now, path.slice(depth));
          });
          if (next.some((error, at) => error !== issues[at]) || next.length < issues.length) setIssues(state, key, next);
        });
      },
    }),
    check: checkWith<Values, Values>((form, context) => {
      const place = (error: FieldsetError): FieldsetError => {
        const { path = [] } = error;
        const key = String(path[0]);
        const rows = formRows.get(form.get)?.(key);
        const found = rows && findPlace(rows, () => ({ path: [key] }), path, 1);
        const now = found?.();
        return found && now ? placed(error, found, now, path.slice(now.path.length)) : error;
      };
      // The values come from `fields`, and the define function's type checked them.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return checkOutput(form as Pick<FormState<FieldsetInput<Fieldset>>, "get" | "run" | "update">, fields, context as never, undefined, place);
    }),
  };
}

/**
 * The step after `withRows` that runs the checks and schemas of `fields` on
 * every submit, as `mountFields` does. Refused values settle the submission as
 * `invalid`. Not exported from the package yet.
 *
 * ```ts
 * const defineChecked = withValidation(withRows(withFields(define)));
 * const team = defineChecked({ fields: { members: each({ id: field(""), name: field("", required) }) } });
 * ```
 *
 * An issue in a row goes on the field it is about, at any depth, and is in that
 * field's `errors` before its user errors. It follows the row and its parents
 * when they move, in the same commit, and goes away with them. An edit keeps it
 * until the next submit, as for any field. An issue about a whole row is only
 * in the errors of the top-level array, and follows the row too.
 *
 * `onSubmit` gets what the schemas return, in new objects and arrays, without
 * the fields whose `submitWhen` is false. The form keeps the values as they
 * were edited, which are also in the context's `input`.
 */
export function withValidation<Options extends ConfigOption>(define: RowsDefine<Options>): ValidatedDefine<Options> {
  return <F extends Fieldset, Props, Result>(
    config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
  ): ValidatedDefinition<Options, F, Props, Result> => {
    const definition = define<F, Props, Result>((props: Props) => {
      // The steps before this one pass `onSubmit` and the other options on without calling them.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const made = (typeof config === "function" ? config(props) : config) as unknown as FieldsConfig<Options, F, Props, Result>;
      // `define` copies every config key to the instance, and mounts with this one.
      return { ...made, "~validation": validation(made.fields) };
    });
    const validated = {
      ...definition,
      "~mount": (...props) => {
        const instance = definition["~mount"](...props);
        // `withRows` made the form from a headless one and from its tracked rows.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const { get, rows } = instance.form as unknown as { readonly get: object; readonly rows: RowsOf };
        formRows.set(get, rows);
        return instance;
      },
    } satisfies RowsDefinition<Options, F, Props, Result>;
    // As above, only the types of `onSubmit` and the options change.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return validated as unknown as ValidatedDefinition<Options, F, Props, Result>;
  };
}
