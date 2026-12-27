import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import type { FieldsetMembers } from "../fields/nested-handles.js";
import { createItemRows, type EachKey, type EachRows, type FormAround, keepErrors, type RootHandle, type TrackedRows } from "../fields/keyed-rows.js";
import { forgetCells } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
import type { DefinitionInstance } from "./definition.js";
import type { ConfigOption, ExtendedDefinition } from "./extension.js";
import type { FieldsConfig, FieldsDefine, FieldsOption } from "./with-fields.js";

/** Returns the rows of the top-level `each` field at `key`, the same object on every call. */
export type FormRows<F extends Fieldset, Extra = unknown> = <K extends EachKey<F>>(key: K) => EachRows<F[K], Extra>;

/** A definition whose forms have `rows`. */
export interface RowsDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result>
  extends ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetInput<F>, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: { readonly rows: FormRows<F> } & FieldsetMembers<F> };
}

/** A define function that needs `fields` and gives its forms `rows`. */
export interface RowsDefine<Options extends ConfigOption> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): RowsDefinition<Options, F, Props, Result>;
  /** Only a type, as in `FieldsDefine`. */
  readonly "~others"?: Options;
  /** Only a type. It tells the validation steps that the forms have `rows`. */
  readonly "~rows"?: true;
}

/**
 * The step after `withFields` that gives a form `rows`, which tracks the rows
 * of each top-level `each` field. A row keeps its identity through edits and
 * moves, so a list rendered by row keeps its elements. Add it after
 * `withFields` and before validation or submission.
 *
 * ```ts
 * const defineRows = withRows(withFields(define));
 * const team = defineRows({
 *   fields: { members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) },
 *   defaultValues: { members: [{ id: "1", name: "Ada" }] },
 * });
 * // In a component, with `const form = useForm(team)`:
 * const members = form.rows("members");
 * const [ada] = members.get().rows;
 * if (ada) members.field(ada, "name").setValue("Grace");
 * ```
 *
 * An `each` directly in a row has its own rows. `members.rows(ada, "tags")`
 * returns them, and they stay with `ada` when it moves.
 *
 * A row's field has its own `dirty` and `touched`, which move with the row.
 * Removing the row for good forgets them. `form.get().touched` has only the form's own fields.
 *
 * It also has `errors`. `members.field(ada, "name").setErrors({ message: "Taken" })`
 * puts one on it. The form keeps that with the errors of `members`, with a
 * `path` that has the row's current index. It follows the row, and goes away
 * when an edit changes that field or the row is removed.
 *
 * `members.append()` adds a row from the defaults of its fields. It takes
 * replacements, and requires a value for each field without a default. A
 * fieldset in a row has handles too: `members.field(ada, "address").field("city")`.
 *
 * `keyOf` matches rows when the whole array is replaced or reset. Without it
 * they stay by index. Two rows of one array with the same key make the mount throw. Later
 * they refuse the write or reset that has them, before anything changes.
 */
export function withRows<Options extends ConfigOption>(define: FieldsDefine<Options>): RowsDefine<Options> {
  const defineRows = <F extends Fieldset, Props, Result>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): RowsDefinition<Options, F, Props, Result> => {
    const definition = define<F, Props, Result>(config);
    // The public `define` sets it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const mount = definition["~mount"] as (...props: readonly unknown[]) => DefinitionInstance & { readonly "~fields": F };
    return {
      ...definition,
      "~mount": (...props) => {
        const instance = mount(...props);
        // `define` mounts a headless form, which has all of these.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const form = instance.form as FormAround;
        const array: (key: string) => RootHandle = memo(new Map<string, RootHandle>(), (key) => keepErrors(form.field(key), form, instance["~fields"], (name): TrackedRows | undefined => rows(name)));
        const { rows, track } = createItemRows(instance["~fields"], (member, state = form.get()) => state[member], array, form);
        track(form.get().values);
        form.beforeWrite(({ values }, _before, undo) => { track(values, undo); });
        form.subscribe(forgetCells);
        // `FormRows` allows only the names of `each` fields, and `withFields` gave the handles their nested ones.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return { ...instance, form: { ...form, field: (key: string) => (rows(key) ? array : form.field)(key), rows } as unknown as { readonly rows: FormRows<F> } & FieldsetMembers<F> };
      },
    };
  };
  // `withSchema` refuses options by their names.
  return Object.assign(defineRows, define);
}
