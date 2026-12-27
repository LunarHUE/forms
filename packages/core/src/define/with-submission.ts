import type { FormError } from "../errors.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FormState } from "../internal/form-state.js";
import { submissionArguments, type SingleShape } from "../submission/arguments.js";
import { placeErrors, type ErrorPlacement, type SubmittedErrors } from "../submission/place.js";
import { trackRejected, type RejectedErrors } from "../submission/rejected.js";
import type {
  AnyDefinition,
  Definition,
  DefinitionConfig,
  DefinitionInstance,
  defineForm,
  ResolveArgs,
  ResolvedDefinition,
  SubmitContext,
} from "./definition.js";
import { configOption, type AnyDefine, type CheckFree, type ConfigOption, type OptionError, type OptionsFor, type OptionsOf } from "./extension.js";
import type { TimedMembers } from "./field-timing.js";
import { connectSteps, type HeadlessForm } from "./headless.js";
import type { ContextFor, OutputSubmissionDefine } from "./output-submission.js";
import { prepareMount } from "./with-engine.js";
import type { FieldsConfig, FieldsOption } from "./with-fields.js";
import type { FieldsetError, OutputConfig } from "./with-output.js";
import type { FormRows } from "./with-rows.js";
import type { FormFields, FormOutput, SchemaConfig, SchemaDefine, SchemaFieldset, SchemaFormMembers } from "./with-schema.js";
import type { OthersOf, RowsMember, ValidatedKind } from "./with-validation.js";
import type { StandardSchemaV1 } from "../standard-schema.js";

/** What `onSubmit` gets besides the values in a form made with `withSubmission` or `withReject`. */
export interface SubmissionContext<Input, Props, Intent> extends SubmitContext<Input, Props> {
  /** This attempt's arguments, with the instance's defaults filled in. Undefined after `withReject`. */
  readonly intent: Intent;
  /**
   * Settles the submission as `rejected` once `onSubmit` returns. The errors go
   * on the fields that still hold what was submitted, and the report says which
   * weren't. Returns undefined without errors, and after the submission has
   * settled or was cancelled. A late call writes nothing.
   *
   * The errors that are still there when a later submit succeeds are cleared,
   * together with the change of status. A `setErrors` on the field makes all it
   * writes manual, so those stay, even if they came from `reject`.
   */
  readonly reject: (this: void, errors?: SubmittedErrors<Input>) => ErrorPlacement<Input> | undefined;
}

/** What one instance's `resolve()` carries to `mountForm`, so only these steps import the code. */
export interface SubmissionWiring<
  Input extends object,
  Intent,
  Call extends readonly unknown[],
  Errors = SubmittedErrors<Input>,
  Placed = ErrorPlacement<Input>,
> extends RejectedErrors {
  /** Makes one attempt's intent from what `submit` was called with. */
  readonly intent: (...call: Call) => Intent;
  readonly place: (
    form: Pick<FormState<Input>, "get" | "run" | "setErrors">,
    input: Input,
    errors: Errors,
  ) => Placed;
}

/** What `form.submit` takes. Overrides are optional exactly when the config always has defaults. */
export type SubmitCall<Args, Defaults> = [Args] extends [undefined]
  ? []
  : undefined extends Defaults
    ? [args: Args]
    : [overrides?: Partial<Args>];

interface SubmitDefaultsOption extends ConfigOption {
  readonly submitDefaults?: unknown;
}

/** Refuses keys that `Args` lacks. A default is only inferred, so TypeScript wouldn't report them. */
type NoExtra<Defaults, Args> = [Exclude<keyof Defaults, keyof Args>] extends [never]
  ? unknown
  : { readonly [K in Exclude<keyof Defaults, keyof Args>]: never };

export interface SubmitDefaults<Args, Defaults> {
  /** Every argument's default for this instance. Without it, each `submit` passes them all. */
  readonly submitDefaults?: Defaults & NoExtra<Defaults, Args>;
}

/** The defaults must be complete. A union of object types can't have any, as in `submissionArguments`. */
export type DefaultsFor<Args> = (Args & SingleShape<Args>) | undefined;

/** The form of a definition with a submission step. `Members` is what the other steps add to it or replace. */
export type SubmissionForm<Input, Result, Intent, Call extends readonly unknown[], Members extends object = object, ErrorType extends FormError = FormError> = ("field" extends keyof Members
  ? // A timed form's handles know more.
    Omit<HeadlessForm<Input, Awaited<Result>, ErrorType, Intent, Call>, "field">
  : HeadlessForm<Input, Awaited<Result>, ErrorType, Intent, Call>) &
  Members;

/** One instance's config, with what its submission step adds. */
export interface ResolvedSubmission<Input extends object, Output, Props, Result, Intent, Call extends readonly unknown[], Nested extends boolean = false>
  extends ResolvedDefinition<Input, Output, Props, Result, ContextFor<Nested, Input, Props, Intent>> {
  /** Internal: what the step gives the mounted form. */
  readonly "~submission": SubmissionWiring<Input, Intent, Call>;
}

/** What both kinds of definition below have. */
interface SubmissionBase<Options extends ConfigOption, Input extends object, Output, Props, Result, Intent, Call extends readonly unknown[], Nested extends boolean>
  extends Pick<Definition<Input, Output, Props, Result>, "~types"> {
  /** Returns the config for one new instance, as `Definition` does. */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedSubmission<Input, Output, Props, Result, Intent, Call, Nested> &
    OptionsFor<Options, Input, Output, Props, Result>;
  /** Internal. The adapters tell by it that `~mount` has the type of the whole form. */
  readonly "~features": object;
}

type MountSubmission<Input, Result, Intent, Call extends readonly unknown[], Members extends object, Nested extends boolean> = (
  ...props: readonly unknown[]
) => DefinitionInstance & { readonly form: SubmissionForm<Input, Result, Intent, Call, Members, Nested extends true ? FieldsetError : FormError> };

/**
 * A definition whose `submit` takes `Call` and whose `onSubmit` gets `Intent`. Mount it with `useForm`,
 * `createForm` or `mountForm`. When `onSubmit` takes something else than the form holds, only `mountForm`
 * can, since its `validate` makes that.
 */
export interface SubmissionDefinition<
  Options extends ConfigOption,
  Input extends object,
  Output,
  Props,
  Result,
  Intent,
  Call extends readonly unknown[],
  Members extends object = object,
  Nested extends boolean = false,
> extends SubmissionBase<Options, Input, Output, Props, Result, Intent, Call, Nested> {
  /** Internal, as in `Definition`. */
  readonly "~mount": [Input] extends [Output]
    ? MountSubmission<Input, Result, Intent, Call, Members, Nested>
    : OptionError<"Nothing makes the values that onSubmit takes. Use withValidation.">;
}

/** The same after `withValidation`, `withTimedValidation` or `withSchema`, whose checks make the output. */
export interface ValidatedSubmissionDefinition<
  Options extends ConfigOption,
  Input extends object,
  Output,
  Props,
  Result,
  Intent,
  Call extends readonly unknown[],
  Members extends object,
  Nested extends boolean = false,
> extends SubmissionBase<Options, Input, Output, Props, Result, Intent, Call, Nested> {
  /** Internal, as in `Definition`. */
  readonly "~mount": MountSubmission<Input, Result, Intent, Call, Members, Nested>;
}

type ValuesConfig<Options extends ConfigOption, Input, Output, Props, Result, Args, Defaults> = DefinitionConfig<
  Input,
  Output,
  Props,
  Result,
  SubmissionContext<Input, Props, Args>
> &
  SubmitDefaults<Args, Defaults> &
  OptionsFor<Options, Input, Output, Props, Result>;

/** The define function after `withSubmission`. It has no `optionNames`, so no other step takes it. */
export type SubmissionDefine<Options extends ConfigOption, Args> = <
  Input extends object,
  Output = Input,
  Props = undefined,
  Result = undefined,
  Defaults extends DefaultsFor<Args> = undefined,
>(
  config:
    | ValuesConfig<Options, Input, Output, Props, Result, Args, Defaults>
    | ((props: Props) => ValuesConfig<Options, Input, Output, Props, Result, Args, Defaults>),
) => SubmissionDefinition<Options, Input, Output, Props, Result, Args, SubmitCall<Args, Defaults>>;

type SubmissionFieldsConfig<Options extends ConfigOption, F extends Fieldset, Output, Props, Result, Args, Defaults, Nested extends boolean = false> = FieldsConfig<
  Options,
  F,
  Props,
  Result,
  Output,
  ContextFor<Nested, FieldsetInput<F>, Props, Args>
> &
  SubmitDefaults<Args, Defaults>;

/** The same after `withFields`. A config without `fields` still works. */
export interface SubmissionFieldsDefine<Options extends ConfigOption, Args> {
  <F extends Fieldset, Output = FieldsetInput<F>, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults>
      | ((props: Props) => SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults>),
  ): SubmissionDefinition<Options & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result, Args, SubmitCall<Args, Defaults>>;
  <Input extends object, Output = Input, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | (ValuesConfig<Options, Input, Output, Props, Result, Args, Defaults> & { readonly fields?: undefined })
      | ((props: Props) => ValuesConfig<Options, Input, Output, Props, Result, Args, Defaults> & { readonly fields?: undefined }),
  ): SubmissionDefinition<Options, Input, Output, Props, Result, Args, SubmitCall<Args, Defaults>>;
}

/** The same after `withRows`. */
export interface SubmissionRowsDefine<Options extends ConfigOption, Args, Nested extends boolean = false> {
  readonly "~rowErrors": Nested extends true ? false : SubmissionRowsDefine<Options, Args, true>;
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | SubmissionFieldsConfig<Options, F, FieldsetInput<F>, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => SubmissionFieldsConfig<Options, F, FieldsetInput<F>, Props, Result, Args, Defaults, Nested>),
  ): SubmissionDefinition<
    Options & FieldsOption<F>,
    FieldsetInput<F>,
    FieldsetInput<F>,
    Props,
    Result,
    Args,
    SubmitCall<Args, Defaults>,
    { readonly rows: FormRows<F> },
    Nested
  >;
}

type ValidatedConfig<Options extends ConfigOption, F extends Fieldset, Props, Result, Args, Defaults, Nested extends boolean> = OutputConfig<
  Options,
  F,
  Props,
  Result,
  ContextFor<Nested, FieldsetInput<F>, Props, Args>
> &
  SubmitDefaults<Args, Defaults>;

/** The same after `withValidation` or `withTimedValidation`. `onSubmit` takes the output of the fields. */
export interface SubmissionValidatedDefine<Kind extends ValidatedKind, Args, Nested extends boolean = false> {
  readonly "~rowErrors": Nested extends true ? false : SubmissionValidatedDefine<Kind, Args, true>;
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | ValidatedConfig<Kind["options"], F, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => ValidatedConfig<Kind["options"], F, Props, Result, Args, Defaults, Nested>),
  ): ValidatedSubmissionDefinition<
    Kind["options"] & FieldsOption<F>,
    FieldsetInput<F>,
    FieldsetOutput<F>,
    Props,
    Result,
    Args,
    SubmitCall<Args, Defaults>,
    RowsMember<F, Kind["rows"]> & (Kind["timed"] extends true ? TimedMembers<F> : object),
    Nested
  >;
}

type SubmissionSchemaConfig<Kind extends ValidatedKind, Known, S extends StandardSchemaV1 | undefined, F, X, Props, Result, Args, Defaults, Read, Nested extends boolean> = {
  readonly schema?: S;
  readonly fields?: F;
  readonly extraFields?: X;
  // The rest only checks these three. Not `Omit`, through which the handler would still get the smaller context.
} & Pick<SchemaConfig<Kind["options"], Known, S, F, X, Props, Result, Read>, "schema" | "fields" | "extraFields" | "defaultValues"> &
  OptionsFor<Kind["options"], FieldsetInput<FormFields<S, F, X, Known, Read>>, FormOutput<S, F, X, Known>, Props, Result> &
  Pick<
    DefinitionConfig<
      NoInfer<FieldsetInput<FormFields<S, F, X, Known, Read>>>,
      NoInfer<FormOutput<S, F, X, Known>>,
      Props,
      Result,
      ContextFor<Nested, NoInfer<FieldsetInput<FormFields<S, F, X, Known, Read>>>, Props, Args>
    >,
    "onSubmit"
  > &
  SubmitDefaults<Args, Defaults>;

/** The same after `withSchema`. */
export interface SubmissionSchemaDefine<Kind extends ValidatedKind, Known, Args, Read, Nested extends boolean = false> {
  readonly "~rowErrors": Nested extends true ? false : SubmissionSchemaDefine<Kind, Known, Args, Read, true>;
  <
    S extends StandardSchemaV1 | undefined = undefined,
    F extends SchemaFieldset = {},
    X extends SchemaFieldset = {},
    Props = undefined,
    Result = undefined,
    Defaults extends DefaultsFor<Args> = undefined,
  >(
    config:
      | SubmissionSchemaConfig<Kind, Known, S, F, X, Props, Result, Args, Defaults, Read, Nested>
      | ((props: Props) => SubmissionSchemaConfig<Kind, Known, S, F, X, Props, Result, Args, Defaults, Read, Nested>),
  ): ValidatedSubmissionDefinition<
    Kind["options"] & FieldsOption<FormFields<S, F, X, Known, Read>>,
    FieldsetInput<FormFields<S, F, X, Known, Read>>,
    FormOutput<S, F, X, Known>,
    Props,
    Result,
    Args,
    SubmitCall<Args, Defaults>,
    SchemaFormMembers<Kind, S, FormFields<S, F, X, Known, Read>, FormOutput<S, F, X, Known>>,
    Nested
  >;
}

/** What `withOutput` returns. It isn't an `AnyDefine`, since an option step would lose the output's type. */
interface AnyOutputDefine {
  (config: never): AnyDefinition;
  readonly "~output": ConfigOption;
}

// `D` isn't limited to functions, for the reason `NeedsFields` gives.
/** The define function after a submission step, or never for what can't have one. */
type WithSubmission<D, Args> = D extends AnyOutputDefine
  ? OutputSubmissionDefine<D["~output"], Args>
  : D extends { readonly "~validated": infer Kind extends ValidatedKind }
    ? SubmissionValidatedDefine<Kind, Args>
    : "~rows" extends keyof D
      ? SubmissionRowsDefine<OthersOf<D>, Args>
      : "~others" extends keyof D
        ? SubmissionFieldsDefine<OthersOf<D>, Args>
        : D extends AnyDefine
          ? SubmissionDefine<OptionsOf<D>, Args>
          : // It has no property to tell it by, so this infers from the alias.
            D extends SchemaDefine<infer Kind, infer Known, infer Read>
            ? SubmissionSchemaDefine<Kind, Known, Args, Read>
            : never;

type EarlierOptions<D> = D extends AnyOutputDefine
  ? D["~output"]
  : D extends { readonly "~validated": infer Kind extends ValidatedKind }
    ? Kind["options"]
    : "~others" extends keyof D
      ? OthersOf<D>
      : D extends AnyDefine
        ? OptionsOf<D>
        : D extends SchemaDefine<infer Kind, unknown, unknown>
          ? Kind["options"]
          : ConfigOption;

/** `unknown` when `D` is a define function without a submission step or an option of the step's name. */
type CheckDefine<D> = [WithSubmission<D, undefined>] extends [never]
  ? OptionError<"Add one submission step, after every other step of the define function.">
  : CheckFree<SubmitDefaultsOption, EarlierOptions<D>>;

/** The step that `withSubmission` and `withReject` are. */
export type SubmissionStep<Args> = <D extends object>(define: D & CheckDefine<D>) => WithSubmission<D, Args>;

interface LooseConfig extends DefinitionConfig<unknown, unknown, unknown, unknown> {
  readonly submitDefaults?: object;
}

function wire(define: unknown, intentOf: (config: LooseConfig) => (args?: object) => unknown): unknown {
  // The steps' types keep the config's, and a base passes on the keys it doesn't know.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = configOption<SubmitDefaultsOption>("submitDefaults")(define as typeof defineForm) as unknown as typeof defineForm;
  return (config: LooseConfig | ((props: unknown) => LooseConfig)) => {
    // Always a callback, so each instance of a static config gets its own copy of the defaults.
    const definition = base((props: unknown) => {
      const own = typeof config === "function" ? config(props) : config;
      return { ...own, "~submission": { ...trackRejected(), intent: intentOf(own), place: placeErrors<Record<string, unknown>, FormError> } };
    });
    // Only an internal define function has none. `mountForm` then makes the form.
    if (!definition["~mount"]) return definition;
    const connected = prepareMount(definition, (options) => ({ ...options, connect: connectSteps }));
    // As `withFeature` leaves it, but with no feature yet.
    return { ...connected, "~features": { mount: connected["~mount"], setups: [] } };
  };
}

const addArguments = (define: unknown) =>
  // Without defaults, `SubmitCall` asks each call for whole arguments.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  wire(define, ({ submitDefaults }) => submissionArguments(submitDefaults as object));

/**
 * The step that gives a form's `submit` arguments of its own, such as which
 * button was pressed. `onSubmit` gets them as `intent`, beside the instance's
 * `props`, and a `reject` that puts a server's errors on the fields.
 *
 * `submitDefaults` holds the instance's defaults and can come from its props.
 * They are read once. A `submit` can then override some or none of them for
 * that attempt. Without `submitDefaults` every `submit` passes all arguments.
 *
 * ```ts
 * interface SaveArguments {
 *   action: "draft" | "publish";
 *   notify: boolean;
 * }
 * const definePost = pipe(define, withSubmission<SaveArguments>());
 * const post = definePost(({ action }: { action: "draft" | "publish" }) => ({
 *   defaultValues: { title: "" },
 *   submitDefaults: { action, notify: false },
 *   onSubmit: async (values, { intent, reject }) => {
 *     const saved = await save(values, intent.action);
 *     if (saved.errors) reject(saved.errors);
 *     return saved.id;
 *   },
 * }));
 * const form = useForm(post, { action: "draft" });
 * await form.submit({ action: "publish" }); // notify stays false.
 * ```
 *
 * It goes after `withFields`, `withRows`, the validation steps and `withSchema`.
 * The form keeps what those add, and `onSubmit` still gets their output.
 * Features go on the definition with `withFeatures`. In a config, custom options
 * with callbacks go after
 * `onSubmit`, or TypeScript can't infer its result.
 *
 * Add `withRowErrors` after this step to reject fields inside rows and groups.
 */
export function withSubmission<Args extends object = never>(
  ...missing: [Args] extends [never] ? [message: "Write the arguments' type, or use withReject."] : []
): SubmissionStep<Args>;
export function withSubmission(): unknown {
  return addArguments;
}

const noIntent = () => undefined;

/** `withSubmission` for a form whose `submit` takes nothing. Its `onSubmit` gets `reject` and an undefined `intent`. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const withReject = ((define: unknown) => wire(define, () => noIntent)) as SubmissionStep<undefined>;
