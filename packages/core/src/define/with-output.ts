import type { FormError } from "../errors.js";
import type { NoFeatures } from "../features/plan.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { SubmissionEngine } from "../submission/engine.js";
import type { MountFieldRowsSubmissionOptions, MountFieldsSubmissionOptions, RowErrorsWiring } from "./output-submission.js";
import { validateFieldset, type CheckSiblings, type FieldsetPath, type FieldsetResult } from "../validation/fieldset.js";
import { currentPath, toError } from "../validation/fieldset-issues.js";
import type { DefinitionTypes, ResolveArgs, ResolvedDefinition, SubmitContext } from "./definition.js";
import type { ConfigOption, OptionsFor } from "./extension.js";
import { checkWith, connectSteps, type Featured, type FeaturesOption, finishWith, type LooseFeatures, type MountedForm, mountHeadless, type ValidateContext } from "./headless.js";
import type { FieldRowsSource, RowsForm } from "./field-rows.js";
import type { FieldTimingSource, StartSubmit, Timed } from "./field-timing.js";
import type { FieldsConfig, FieldsDefine, FieldsOption } from "./with-fields.js";

/** An error of a form from `mountFields`. */
export interface FieldsetError extends FormError {
  /** Where the refused value is, from the root of the form. A user error has none unless you give it one. */
  readonly path?: FieldsetPath;
}

/**
 * Marks an output that `mountFields` made. Only a type. Without it `mountForm`
 * would take a definition whose output has the input's type, and skip its checks.
 */
interface Checked {
  readonly "~checked": true;
}

/** The `fields` option, refused when one of them depends on or reads a field that isn't beside it. */
interface CheckedFields<F extends Fieldset> extends FieldsOption<F> {
  readonly fields: F & CheckSiblings<F>;
}

/** One instance's config, with the checked output for its `onSubmit`. A submission step gives that a larger `Context`. */
export type ResolvedOutput<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Context = SubmitContext<FieldsetInput<F>, Props>,
> = ResolvedDefinition<FieldsetInput<F>, FieldsetOutput<F> & Checked, Props, Result, Context> &
  CheckedFields<F> &
  OptionsFor<Options, FieldsetInput<F>, FieldsetOutput<F>, Props, Result>;

/** A definition whose `onSubmit` takes the output of its fields. Mount it with `mountFields`. */
export interface OutputDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result> {
  /** Only a type. It is never set at runtime. */
  readonly "~types"?: DefinitionTypes<FieldsetInput<F>, FieldsetOutput<F>, Props, Awaited<Result>>;
  /** Returns the config for one new instance, as `Definition` does. */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedOutput<Options, F, Props, Result>;
}

/** A config whose `onSubmit` takes the output of `fields`. */
export type OutputConfig<
  Options extends ConfigOption,
  F extends Fieldset,
  Props,
  Result,
  Context = SubmitContext<FieldsetInput<F>, Props>,
> = FieldsConfig<Options, F, Props, Result, FieldsetOutput<F>, Context> & {
  readonly fields: CheckSiblings<F>;
};

/** A define function that needs `fields` and gives `onSubmit` their output. */
export interface OutputDefine<Options extends ConfigOption> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
  ): OutputDefinition<Options, F, Props, Result>;
  /** Only a type, for the submission steps. It is never set at runtime. */
  readonly "~output": Options;
}

/**
 * The step after `withFields` that types `onSubmit` with what the fields'
 * schemas return. It changes only types, which later steps would lose, so
 * only a submission step can follow it. `mountFields` makes the output.
 *
 * ```ts
 * const define = pipe(defineForm, withFields, withOutput);
 * const booking = define(({ guest }: { guest: string }) => ({
 *   fields: { guest: field("", validate(required)), nights: schemaField(countSchema, "1") },
 *   defaultValues: { guest },
 *   onSubmit: (values) => save(values.guest, values.nights), // A string and a number.
 * }));
 * const { form, dispose } = mountFields({ definition: booking, engine: createSubmissionEngine }, { guest: "Ada" });
 * ```
 */
export function withOutput<Options extends ConfigOption>(define: FieldsDefine<Options>): OutputDefine<Options> {
  // `withFields` passes `onSubmit` and the other options on without calling them.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return define as unknown as OutputDefine<Options>;
}

export interface MountFieldsOptions<F extends Fieldset, Props, Result> {
  readonly definition: Pick<OutputDefinition<ConfigOption, F, Props, Result>, "resolve">;
  readonly engine: SubmissionEngine;
  /**
   * Pass `fieldRows()` to give the form `rows`, which tracks each top-level
   * `each` field, and to keep errors on their rows at any depth when rows move.
   * Has no default, so a form without it doesn't ship that code.
   */
  readonly rows?: FieldRowsSource | undefined;
  /**
   * Pass `fieldTiming()` to also check fields on edits and blurs, and to give
   * the form `validate`. Has no default, so a form without it doesn't ship that code.
   */
  readonly timing?: FieldTimingSource | undefined;
}

/** `mountFields` options for a form with `rows`. */
export interface MountFieldRowsOptions<F extends Fieldset, Props, Result> extends MountFieldsOptions<F, Props, Result> {
  readonly rows: FieldRowsSource;
}

/** `mountFields` options for a form with timed checks. */
export interface MountTimedOptions<F extends Fieldset, Props, Result> extends MountFieldsOptions<F, Props, Result> {
  readonly timing: FieldTimingSource;
}

/** The form inside `mountFields`, where its call and its intent are unknown. */
type LooseForm<F extends Fieldset, Result> = MountedForm<FieldsetInput<F>, Result, FieldsetError, unknown, unknown[]>["form"];

/**
 * Validates one submission's input and puts the issues on the top-level fields they are in.
 * `place` can swap each error for a copy, once its path is the current one.
 * `validate` replaces the validation of the fields one by one.
 *
 * When edits made every issue stale, the form shows none of them, so the
 * submission is cancelled and not invalid. A newer check of the same value may
 * have written its own issue in place of this one's, which still counts.
 */
export function checkOutput<F extends Fieldset>(
  form: Pick<FormState<FieldsetInput<F>>, "get" | "run" | "update">,
  fields: F & CheckSiblings<F>,
  { input, signal, "~discard": discard }: ValidateContext<FieldsetInput<F>>,
  start?: StartSubmit,
  place = (error: FieldsetError) => error,
  validate = validateFieldset,
) {
  // Before the checks, so that an edit from here on counts as newer.
  const claim = start?.();
  const finish = (result: FieldsetResult<FieldsetOutput<F>>) => {
    if (result.status === "cancelled" || signal.aborted) return false;
    // The engine settles as `failed` with what was thrown. The value may be fine, so the issues stay.
    if (result.status === "failed") throw result.failures[0]?.cause;
    const found = result.status === "invalid" ? result.issues : [];
    form.run(() => {
      const { values } = form.get();
      const current = found.flatMap((issue) => {
        const path = currentPath(fields, issue, input, values);
        return path ? [place(toError({ ...issue, path }))] : [];
      });
      for (const key of claim?.() ?? Object.keys(fields)) {
        // This also clears the older issues, which this run replaces even where the value was edited.
        setIssues<Record<string, unknown>>(form, key, current.filter(({ path }) => path?.[0] === key));
      }
      const { issues } = form.get();
      if (found.length > 0 && !current.some(({ path = [] }) => listAt(issues, String(path[0])).length > 0)) discard?.();
    });
    // This is the one place that makes a checked output.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return result.status === "valid" && { input, output: result.output as FieldsetOutput<F> & Checked };
  };
  const result = validate<F>(fields, input, { signal });
  return result instanceof Promise ? result.then(finish) : finish(result);
}

/**
 * `mountForm` for a definition made with `withOutput`. Every submit runs each
 * field's checks and schema once on the values from when it started, and
 * `onSubmit` gets the output.
 *
 * Refused values settle the submission as `invalid`. Their errors go on the
 * top-level field they are in, with the full `path`, next to the user errors.
 *
 * An edit while an asynchronous schema runs drops only the errors it may have
 * made stale: those of the edited field and of checks that name it. Any change
 * to an array drops the errors about the array itself. An error in a row
 * follows it to its new index when the array's `keyOf` finds it. Without
 * `keyOf`, an edited row loses all its errors, since it may be another row.
 * When no error is left to show, the submission settles as `cancelled`.
 *
 * A check or schema that throws settles it as `failed` with what it threw, the
 * first one in declaration order. The form then keeps the issues it had.
 *
 * With `rows: fieldRows()` the form also has `rows`, for its `each` fields.
 *
 * With `withSubmission` or `withReject` after `withOutput`, `submit` and
 * `onSubmit`'s context get what they add, as in `mountForm`.
 * With `timing: fieldTiming()` it also checks fields on edits and blurs.
 * `features` works as in `mountForm`. The features get the whole form, with
 * its `rows` and timed handles, and are cleaned up before those are disposed.
 */
export function mountFields<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountFieldRowsSubmissionOptions<F, Props, Result, Intent, Call> & { readonly timing: FieldTimingSource } &
    FeaturesOption<Timed<F, RowsForm<F, Result, Intent, Call>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, RowsForm<F, Result, Intent, Call>>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountFieldsSubmissionOptions<F, Props, Result, Intent, Call> & { readonly timing: FieldTimingSource } &
    FeaturesOption<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountFieldRowsSubmissionOptions<F, Props, Result, Intent, Call> &
    FeaturesOption<RowsForm<F, Result, Intent, Call>, Features>,
  ...props: ResolveArgs<Props>
): Featured<RowsForm<F, Result, Intent, Call>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Intent, Call extends readonly unknown[], Features extends object = NoFeatures>(
  options: MountFieldsSubmissionOptions<F, Props, Result, Intent, Call> &
    FeaturesOption<MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Features extends object = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> & MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, RowsForm<F, Result>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, RowsForm<F, Result>>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Features extends object = NoFeatures>(
  options: MountTimedOptions<F, Props, Result> &
    FeaturesOption<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>, Features>,
  ...props: ResolveArgs<Props>
): Featured<Timed<F, MountedForm<FieldsetInput<F>, Result, FieldsetError>>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Features extends object = NoFeatures>(
  options: MountFieldRowsOptions<F, Props, Result> &
    FeaturesOption<RowsForm<F, Result>, Features>,
  ...props: ResolveArgs<Props>
): Featured<RowsForm<F, Result>, Features>;
export function mountFields<F extends Fieldset, Props, Result, Features extends object = NoFeatures>(
  options: MountFieldsOptions<F, Props, Result> &
    FeaturesOption<MountedForm<FieldsetInput<F>, Result, FieldsetError>, Features>,
  ...props: ResolveArgs<Props>
): Featured<MountedForm<FieldsetInput<F>, Result, FieldsetError>, Features>;
// As in `mountForm`, the call and its intent are unknown in here.
export function mountFields<F extends Fieldset, Props, Result>(
  { definition, engine, rows, timing, features }: Pick<MountFieldsOptions<F, Props, Result>, "engine" | "rows" | "timing"> & {
    readonly definition: { readonly resolve: (...props: ResolveArgs<Props>) => ResolvedOutput<ConfigOption, F, Props, Result, never> };
    readonly features?: LooseFeatures | undefined;
  },
  ...props: ResolveArgs<Props>
): MountedForm<FieldsetInput<F>, Result, FieldsetError, unknown, unknown[]> {
  // Resolved here and not by `mountHeadless`, because the checks need this instance's fields.
  // `mountHeadless` finds a submission step's part in it, whatever this type says.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const resolved = definition.resolve(...props) as ResolvedOutput<ConfigOption, F, Props, Result> & {
    readonly "~submission"?: Partial<RowErrorsWiring<F>>;
  };
  const tracked = rows?.<F>(resolved.fields);
  const timed = timing?.<F>(resolved.fields);
  const keep = resolved["~submission"]?.wrapState;
  // Outside the rows, which clear or move user errors first, and inside the checks.
  const wrapRest = keep && timed ? (state: FormState<FieldsetInput<F>>) => timed.wrapState(keep(state)) : (keep ?? timed?.wrapState);
  return mountHeadless(
    {
      definition: { resolve: () => resolved },
      engine,
      check: checkWith<FieldsetInput<F>, FieldsetOutput<F> & Checked>((form, context) => checkOutput(form, resolved.fields, context, timed?.startSubmit)),
      // The checks run after the rows moved the issues, and also on what the rows write.
      wrapState: tracked ? (state) => tracked.wrapState(state, wrapRest) : wrapRest,
      connect: connectSteps,
      // Before the features, so that they get the form the caller gets.
      ...finishWith(features, (form: LooseForm<F, Result>) => {
        // `mountHeadless` disposes the plain form itself.
        const plain = { form, dispose() {} };
        const extended = timed ? timed.extend(plain) : plain;
        return tracked ? tracked.extend(extended) : extended;
      }),
    },
    ...props,
  );
}
