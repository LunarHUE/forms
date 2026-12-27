import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import { createItemRows, type EachKey, type EachRows, type FormAround, keepErrors, type RootHandle } from "../fields/keyed-rows.js";
import { forgetCells } from "../internal/form-state.js";
import { memo } from "../internal/memo.js";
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
 * `keyOf` matches rows when the whole array is replaced or reset. Without it
 * they stay by index. Two rows of one array with the same key make the mount throw. Later
 * they refuse the write or reset that has them, before anything changes.
 */
export function withRows<Options extends ConfigOption>(define: FieldsDefine<Options>): RowsDefine<Options> {
  return <F extends Fieldset, Props, Result>(
    config: FieldsConfig<Options, F, Props, Result> | ((props: Props) => FieldsConfig<Options, F, Props, Result>),
  ): RowsDefinition<Options, F, Props, Result> => {
    /** Gives the mount that is about to resolve its config the fields in it. */
    let claim: ((own: Fieldset) => void) | undefined;
    const definition = define<F, Props, Result>((props: Props) => {
      // Taken before the config runs, since that or the engine may resolve or mount this definition again.
      const give = claim;
      claim = undefined;
      const made = typeof config === "function" ? config(props) : config;
      give?.(made.fields);
      return made;
    });
    // The public `define` sets it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const mount = definition["~mount"] as (...props: readonly unknown[]) => DefinitionInstance;
    return {
      ...definition,
      "~mount": (...props) => {
        let fields: Fieldset = {};
        claim = (own) => { fields = own; };
        // It resolves the config before it calls anything else.
        const instance = mount(...props);
        // `define` mounts a headless form, which has all of these.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const form = instance.form as FormAround;
        const array = memo(new Map<string, RootHandle>(), (key) => keepErrors(form.field(key), form));
        const { rows, track } = createItemRows(fields, (member, state = form.get()) => state[member], array, form);
        track(form.get().values);
        form.beforeWrite(({ values }) => { track(values); });
        form.subscribe(forgetCells);
        // `FormRows` allows only the names of `each` fields.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return { ...instance, form: { ...form, field: (key: string) => (rows(key) ? array : form.field)(key), rows: rows as unknown as FormRows<F> } };
      },
    };
  };
}
