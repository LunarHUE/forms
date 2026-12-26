import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FormState } from "../internal/form-state.js";
import type { SubmissionEngineFor } from "../submission/engine.js";
import { keepRowErrors, placeRowErrors, type RowErrorPlacement, type SubmittedRowErrors } from "../submission/place-rows.js";
import type { RejectedErrors } from "../submission/rejected.js";
import type { DefinitionTypes, ResolveArgs, SubmitContext } from "./definition.js";
import type { ConfigOption } from "./extension.js";
import type { FieldRowsSource } from "./field-rows.js";
import type { FieldsetError, MountFieldsOptions, OutputConfig, ResolvedOutput } from "./with-output.js";
import type { DefaultsFor, SubmissionContext, SubmissionWiring, SubmitCall, SubmitDefaults } from "./with-submission.js";

/** What `onSubmit` gets besides the output in a form made with `withRowErrors`. */
export interface RowSubmissionContext<Input, Props, Intent> extends SubmitContext<Input, Props> {
  /** This attempt's arguments, as in `SubmissionContext`. */
  readonly intent: Intent;
  /**
   * `SubmissionContext`'s `reject`, which also takes dotted names such as
   * `"members.0.email"`. An index is the row's place in the submitted input.
   * The report's paths say where each field is now.
   */
  readonly reject: (this: void, errors?: SubmittedRowErrors<Input, FieldsetError>) => RowErrorPlacement<FieldsetError> | undefined;
}

type ContextFor<Nested extends boolean, Input, Props, Intent> = Nested extends true
  ? RowSubmissionContext<Input, Props, Intent>
  : SubmissionContext<Input, Props, Intent>;

/** What `mountFields` needs of the wiring. Each step's `place` takes errors of its own type, which only `onSubmit` sees. */
interface FieldsWiring<F extends Fieldset, Intent, Call extends readonly unknown[]> {
  readonly "~submission": SubmissionWiring<FieldsetInput<F>, Intent, Call, never, unknown>;
}

/** What `withRowErrors` adds to the wiring, for `mountFields`. */
export interface RowErrorsWiring<F extends Fieldset> {
  /** Wraps the new instance's state after its rows did, so that edits keep the nested errors that still hold. */
  readonly wrapState: (state: FormState<FieldsetInput<F>>) => FormState<FieldsetInput<F>>;
}

/** An `OutputDefinition` whose `submit` takes `Call` and whose `onSubmit` gets `Intent`. Mount it with `mountFields`. */
export interface OutputSubmissionDefinition<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Intent,
  Call extends readonly unknown[],
  Context = SubmissionContext<FieldsetInput<F>, Props, Intent>,
> {
  /** Only a type. It is never set at runtime. */
  readonly "~types"?: DefinitionTypes<FieldsetInput<F>, FieldsetOutput<F>, Props, Awaited<Result>>;
  /** Returns the config for one new instance, as `Definition` does. */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedOutput<Options, F, Props, Result, Context> & FieldsWiring<F, Intent, Call>;
}

type Config<Options extends ConfigOption, F extends Fieldset, Props, Result, Args, Defaults, Nested extends boolean> = OutputConfig<
  Options,
  F,
  Props,
  Result,
  ContextFor<Nested, FieldsetInput<F>, Props, Args>
> &
  SubmitDefaults<Args, Defaults>;

/** The define function after `withOutput` and a submission step. Only `withRowErrors` takes it, once. */
export interface OutputSubmissionDefine<Options extends ConfigOption, Args, Nested extends boolean = false> {
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | Config<Options, F, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => Config<Options, F, Props, Result, Args, Defaults, Nested>),
  ): OutputSubmissionDefinition<
    Options,
    F,
    Props,
    Result,
    Args,
    SubmitCall<Args, Defaults>,
    ContextFor<Nested, FieldsetInput<F>, Props, Args>
  >;
  /** Only a type. It is never set at runtime. */
  readonly "~submits": { readonly options: Options; readonly args: Args; readonly nested: Nested };
}

/** Fits either step's context. The rest is written out, because TypeScript infers literal props from it. */
interface AnyContext<F extends Fieldset, Props, Intent> extends SubmitContext<FieldsetInput<F>, Props> {
  readonly intent: Intent;
  readonly reject: never;
}

/** `mountFields` options for a definition that also has a submission step. */
export interface MountFieldsSubmissionOptions<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[]>
  extends Pick<MountFieldsOptions<F, Props, Result>, "rows" | "timing"> {
  readonly engine: SubmissionEngineFor<NoInfer<Intent>>;
  readonly definition: Pick<OutputSubmissionDefinition<ConfigOption, F, Props, Result, Intent, Call, AnyContext<F, Props, Intent>>, "resolve">;
}

/** The same for a form with `rows`. */
export interface MountFieldRowsSubmissionOptions<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[]>
  extends MountFieldsSubmissionOptions<F, Props, Result, Intent, Call> {
  readonly rows: FieldRowsSource;
}

type State = Pick<FormState<FieldsetInput<Fieldset>, FieldsetError>, "get" | "run" | "setErrors">;

interface LooseDefinition {
  readonly resolve: (...props: readonly unknown[]) => { readonly fields: Fieldset; readonly "~submission": RejectedErrors };
}

/**
 * The step after `withSubmission` or `withReject` that lets `reject` name a
 * field in a row or a group. An error of a row goes to where the row is now,
 * found by the `keyOf` of its `each`. See `placeRowErrors` for the rules.
 *
 * It needs `withOutput`, and works with or without `rows: fieldRows()`. Once
 * placed, an error with a dotted name stays until its own field changes. It
 * follows its row when rows move, and edits elsewhere in the row or group and
 * other rows' removal keep it. It goes away with its row, and when `keyOf`
 * can't tell where the row is. Without `keyOf` that is so after any edit of
 * the row. An error with a top-level name is an ordinary user error, which any
 * edit of that field clears. The next successful submit clears both.
 *
 * A step of its own, so a form that only rejects top-level fields doesn't ship
 * the code that finds rows.
 *
 * ```ts
 * const define = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors);
 * const team = define({
 *   fields: { members: each(member, { keyOf: (row) => row.id }) },
 *   submitDefaults: { notify: false },
 *   onSubmit: async (values, { intent, reject }) => {
 *     const saved = await save(values, intent.notify);
 *     if (saved.taken) reject({ "members.0.email": { message: "Taken" } });
 *   },
 * });
 * const { form } = mountFields({ definition: team, engine: createSubmissionEngine, rows: fieldRows() });
 * await form.submit({ notify: true });
 * ```
 */
export function withRowErrors<Options extends ConfigOption, Args>(
  define: OutputSubmissionDefine<Options, Args>,
): OutputSubmissionDefine<Options, Args, true> {
  // The config's types matter only to its author. In here it is passed on as it is.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = define as unknown as (config: unknown) => LooseDefinition;
  const nested = (config: unknown): LooseDefinition => {
    const { resolve } = base(config);
    return {
      resolve: (...props) => {
        const resolved = resolve(...props);
        const { fields, "~submission": wiring } = resolved;
        // This instance's nested errors, so that edits treat no other user error differently.
        const placed = new WeakSet();
        const place = (form: State, input: FieldsetInput<Fieldset>, errors: SubmittedRowErrors<FieldsetInput<Fieldset>, FieldsetError>) =>
          placeRowErrors(wiring.claim(form, placed), fields, input, errors, placed);
        const { wrapState }: RowErrorsWiring<Fieldset> = { wrapState: (state) => keepRowErrors(state, fields, placed, wiring.moved) };
        return { ...resolved, "~submission": { ...wiring, place, wrapState } };
      },
    };
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return nested as unknown as OutputSubmissionDefine<Options, Args, true>;
}
