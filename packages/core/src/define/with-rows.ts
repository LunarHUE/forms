import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import { createItemRows, type EachKey, type EachRows, type FormAround } from "../fields/keyed-rows.js";
import type { Cell } from "../internal/form-state.js";
import type { DefinitionInstance } from "./definition.js";
import type { ConfigOption, ExtendedDefinition } from "./extension.js";
import type { FieldsConfig, FieldsDefine, FieldsOption } from "./with-fields.js";

/** Returns the rows of the top-level `each` field at `key`, the same object on every call. */
export type FormRows<F extends Fieldset> = <K extends EachKey<F>>(key: K) => EachRows<F[K]>;

/** A definition whose forms have `rows`. */
export interface RowsDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result>
  extends ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetInput<F>, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: { readonly rows: FormRows<F> } };
}

/** A define function that needs `fields` and gives its forms `rows`. */
export type RowsDefine<Options extends ConfigOption> = <F extends Fieldset, Props = undefined, Result = undefined>(
  config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
) => RowsDefinition<Options, F, Props, Result>;

/**
 * The step after `withFields` that gives a form `rows`, which tracks the rows
 * of each top-level `each` field. A row keeps its identity through edits and
 * moves, so a list rendered by row keeps its elements. Add it last, after any
 * custom options.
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
 * `keyOf` matches rows when the whole array is replaced or reset. Without it
 * they stay by index. Two rows of one array with the same key make the mount throw. Later
 * they refuse the write or reset that has them, before anything changes.
 */
export function withRows<Options extends ConfigOption>(define: FieldsDefine<Options>): RowsDefine<Options> {
  return <F extends Fieldset, Props, Result>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): RowsDefinition<Options, F, Props, Result> => {
    let fields: Fieldset = {};
    const definition = define<F, Props, Result>((props: Props) => {
      const made = typeof config === "function" ? config(props) : config;
      ({ fields } = made);
      return made;
    });
    // The public `define` sets it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const mount = definition["~mount"] as (...props: readonly unknown[]) => DefinitionInstance;
    return {
      ...definition,
      "~mount": (...props) => {
        const instance = mount(...props);
        // `define` mounts a headless form, which has all of these.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const form = instance.form as FormAround;
        // Mounting just resolved the config, so these are this instance's own fields.
        const { rows, track } = createItemRows(fields, (member) => form.get()[member], form.field, form);
        track(form.get().values);
        form.beforeWrite(({ values }) => { track(values); });
        // Lets go of the cells of removed rows. Once committed, no rollback brings them back.
        form.subscribe(({ "~cells": cells }) => {
          // The one place that changes a list in place, since writing a new one would commit again.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (cells as Cell[]).splice(0, cells.length, ...cells.filter(({ item }) => item("values")));
        });
        // `FormRows` allows only the names of `each` fields.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return { ...instance, form: { ...form, rows: rows as unknown as FormRows<F> } };
      },
    };
  };
}
