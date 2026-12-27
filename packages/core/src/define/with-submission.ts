import type { FormError } from "../errors.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FieldsetMembers } from "../fields/nested-handles.js";
import type { FormState } from "../internal/form-state.js";
import { submissionArguments, type SingleShape } from "../submission/arguments.js";
import { placeErrors, type ErrorPlacement, type RejectReport, type SubmittedErrors, type SuccessOf } from "../submission/place.js";
import { trackRejected, type RejectedErrors } from "../submission/rejected.js";
import type {
  Definition,
  DefinitionConfig,
  DefinitionInstance,
  defineForm,
  ResolveArgs,
  ResolvedDefinition,
  SubmitContext,
} from "./definition.js";
import { configOption, type AnyDefine, type CheckFree, type ConfigOption, type OptionError, type OptionsFor, type OptionsOf, type WithoutUI } from "./extension.js";
import type { BlurOf, TimedMembers } from "./field-timing.js";
import { connectSteps, type ConnectSteps } from "./connect-steps.js";
import type { HeadlessForm } from "./headless.js";
import type { ContextFor } from "./output-submission.js";
import { prepareMount } from "./prepare-mount.js";
import type { FieldsConfig, FieldsOption } from "./with-fields.js";
import type { FieldsetError, OutputConfig } from "./with-output.js";
import type { FormRows } from "./with-rows.js";
import type { FormFields, FormOutput, SchemaConfig, SchemaDefine, SchemaFieldset, SchemaFormMembers } from "./with-schema.js";
import type { OthersOf, RowsMember, ValidatedKind } from "./with-validation.js";
import type { StandardSchemaV1 } from "../standard-schema.js";

/** What `onSubmit` gets besides the values in a form made with `withSubmission` or `withReject`. */
export interface SubmissionContext<Input, Props, Intent> extends IntentContext<Input, Props, Intent> {
  /**
   * Settles the submission as `rejected` once `onSubmit` returns. The errors go
   * on the fields that still hold what was submitted, and the report says which
   * weren't. A call without errors gets an empty report. So does a late one,
   * after the submission has settled or was cancelled, which writes nothing.
   *
   * `return reject(errors)` leaves `onSubmit` early and adds nothing to the
   * form's result type.
   *
   * The errors that are still there when a later submit succeeds are cleared,
   * together with the change of status. A `setErrors` on the field makes all it
   * writes manual, so those stay, even if they came from `reject`.
   */
  readonly reject: (this: void, errors?: SubmittedErrors<Input>) => RejectReport<ErrorPlacement<Input>>;
}

/** `true` after `withRowErrors`, `false` for a `reject` of top-level fields, and `"none"` after `withIntent`, which has no `reject`. */
export type RejectKind = boolean | "none";

/** What `onSubmit` gets besides the values in a form made with `withIntent`. */
export interface IntentContext<Input, Props, Intent> extends SubmitContext<Input, Props> {
  /** This attempt's arguments, with the instance's defaults filled in. */
  readonly intent: Intent;
}

/** What `withIntent` carries to the mounted form. It has nothing of a rejection, so such a form ships none of that code. */
export interface IntentWiring<Intent, Call extends readonly unknown[]> {
  /** Makes one attempt's intent from what `submit` was called with. */
  readonly intent: (...call: Call) => Intent;
  /** What `onSubmit`'s context gets from one attempt, besides the input, props and signal. */
  readonly context: (attempt: { readonly intent: unknown; reject(errors?: never): unknown }) => object;
}

/** What one instance's `resolve()` carries to the mounted form, so only these steps import the code. */
export interface SubmissionWiring<
  Input extends object,
  Intent,
  Call extends readonly unknown[],
> extends RejectedErrors, IntentWiring<Intent, Call> {
  readonly place: (
    form: Pick<FormState<Input>, "get" | "run" | "setErrors">,
    input: Input,
    errors: SubmittedErrors<Input>,
  ) => ErrorPlacement<Input>;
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
    Omit<HeadlessForm<Input, SuccessOf<Result>, ErrorType, Intent, Call>, "field">
  : HeadlessForm<Input, SuccessOf<Result>, ErrorType, Intent, Call>) &
  Members;

/** One instance's config, with what its submission step adds. */
export interface ResolvedSubmission<Input extends object, Output, Props, Result, Intent, Call extends readonly unknown[], Nested extends RejectKind = false>
  extends ResolvedDefinition<Input, Output, Props, Result, ContextFor<Nested, Input, Props, Intent>> {
  /** Internal: what the step gives the mounted form. */
  readonly "~submission": Nested extends "none" ? IntentWiring<Intent, Call> : SubmissionWiring<Input, Intent, Call>;
}

/** What both kinds of definition below have. */
interface SubmissionBase<Options extends ConfigOption, Input extends object, Output, Props, Result, Intent, Call extends readonly unknown[], Nested extends RejectKind>
  extends Pick<Definition<Input, Output, Props, SuccessOf<Result>>, "~types"> {
  /** Returns the config for one new instance, as `Definition` does. */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedSubmission<Input, Output, Props, Result, Intent, Call, Nested> &
    OptionsFor<Options, Input, Output, Props, SuccessOf<Result>>;
  /** Internal. The adapters tell by it that `~mount` has the type of the whole form. */
  readonly "~features": object;
}

/** The errors of a form, which have a path once `withRowErrors` places them. */
export type ErrorOf<Nested extends RejectKind> = Nested extends true ? FieldsetError : FormError;

/** The same step after `withRowErrors`, which only a step with a top-level `reject` can get. */
type RowErrorsOf<Nested extends RejectKind, Define> = Nested extends false ? Define : false;

type MountSubmission<Input, Result, Intent, Call extends readonly unknown[], Members extends object, Nested extends RejectKind> = (
  ...props: readonly unknown[]
) => DefinitionInstance & { readonly form: SubmissionForm<Input, Result, Intent, Call, Members, ErrorOf<Nested>> };

/**
 * A definition whose `submit` takes `Call` and whose `onSubmit` gets `Intent`. Mount it with `useForm`
 * or `createForm`. They refuse one whose `onSubmit` takes something else than the form holds, which
 * only a validation step makes.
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
  Nested extends RejectKind = false,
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
  Nested extends RejectKind = false,
> extends SubmissionBase<Options, Input, Output, Props, Result, Intent, Call, Nested> {
  /** Internal, as in `Definition`. */
  readonly "~mount": MountSubmission<Input, Result, Intent, Call, Members, Nested>;
}

export type SubmissionValuesConfig<Options extends ConfigOption, Input, Output, Props, Result, Args, Defaults, Nested extends RejectKind = false> = DefinitionConfig<
  Input,
  Output,
  Props,
  Result,
  ContextFor<Nested, Input, Props, Args>
> &
  SubmitDefaults<Args, Defaults> &
  OptionsFor<Options, Input, Output, Props, SuccessOf<Result>>;

/** What a submission step tells `withUI` about the define function it made. `from` names the step before it. */
export interface SubmittedKind {
  readonly from: "values" | "fields" | "rows" | "validation" | "schema";
  /** The options, or the `ValidatedKind` after a validation step. */
  readonly base: unknown;
  readonly args: unknown;
  readonly nested: RejectKind;
}

/** The define function after `withSubmission`. It has no `optionNames`, so only `withUI` takes it. */
export interface SubmissionDefine<Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  <Input extends object, Output = Input, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | SubmissionValuesConfig<Options, Input, Output, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => SubmissionValuesConfig<Options, Input, Output, Props, Result, Args, Defaults, Nested>),
  ): SubmissionDefinition<Options, Input, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested>;
  /** Only a type. It is never set at runtime. */
  readonly "~submitted"?: { readonly from: "values"; readonly base: Options; readonly args: Args; readonly nested: Nested };
}

export type SubmissionFieldsConfig<Options extends ConfigOption, F extends Fieldset, Output, Props, Result, Args, Defaults, Nested extends RejectKind = false> = FieldsConfig<
  ConfigOption,
  F,
  Props,
  Result,
  Output,
  ContextFor<Nested, FieldsetInput<F>, Props, Args>
> &
  SubmitDefaults<Args, Defaults> &
  // Not through `FieldsConfig`, which would give them a rejection's report as a result.
  OptionsFor<Options, FieldsetInput<F>, Output, Props, SuccessOf<Result>>;

/** The same after `withFields`. A config without `fields` still works. */
export interface SubmissionFieldsDefine<Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  /** Only a type, as in `SubmissionDefine`. */
  readonly "~submitted"?: { readonly from: "fields"; readonly base: Options; readonly args: Args; readonly nested: Nested };
  <F extends Fieldset, Output = FieldsetInput<F>, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults, Nested>),
  ): SubmissionDefinition<Options & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result, Args, SubmitCall<Args, Defaults>, FieldsetMembers<F>, Nested>;
  <Input extends object, Output = Input, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | (SubmissionValuesConfig<Options, Input, Output, Props, Result, Args, Defaults, Nested> & { readonly fields?: undefined })
      | ((props: Props) => SubmissionValuesConfig<Options, Input, Output, Props, Result, Args, Defaults, Nested> & { readonly fields?: undefined }),
  ): SubmissionDefinition<Options, Input, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested>;
}

/** The same after `withRows`. */
export interface SubmissionRowsDefine<Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  readonly "~rowErrors": RowErrorsOf<Nested, SubmissionRowsDefine<Options, Args, true>>;
  /** Only a type, as in `SubmissionDefine`. */
  readonly "~submitted"?: { readonly from: "rows"; readonly base: Options; readonly args: Args; readonly nested: Nested };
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
    { readonly rows: FormRows<F> } & FieldsetMembers<F, ErrorOf<Nested>>,
    Nested
  >;
}

export type SubmissionValidatedConfig<Options extends ConfigOption, F extends Fieldset, Props, Result, Args, Defaults, Nested extends RejectKind> = OutputConfig<
  ConfigOption,
  F,
  Props,
  Result,
  ContextFor<Nested, FieldsetInput<F>, Props, Args>
> &
  SubmitDefaults<Args, Defaults> &
  OptionsFor<Options, FieldsetInput<F>, FieldsetOutput<F>, Props, SuccessOf<Result>>;

/** The same after `withValidation` or `withTimedValidation`. `onSubmit` takes the output of the fields. */
export interface SubmissionValidatedDefine<Kind extends ValidatedKind, Args, Nested extends RejectKind = false> {
  readonly "~rowErrors": RowErrorsOf<Nested, SubmissionValidatedDefine<Kind, Args, true>>;
  /** Only a type, as in `SubmissionDefine`. */
  readonly "~submitted"?: { readonly from: "validation"; readonly base: Kind; readonly args: Args; readonly nested: Nested };
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined>(
    config:
      | SubmissionValidatedConfig<Kind["options"], F, Props, Result, Args, Defaults, Nested>
      | ((props: Props) => SubmissionValidatedConfig<Kind["options"], F, Props, Result, Args, Defaults, Nested>),
  ): ValidatedSubmissionDefinition<
    Kind["options"] & FieldsOption<F>,
    FieldsetInput<F>,
    FieldsetOutput<F>,
    Props,
    Result,
    Args,
    SubmitCall<Args, Defaults>,
    RowsMember<F, Kind["rows"], BlurOf<Kind["timed"]>> & (Kind["timed"] extends true ? TimedMembers<F> : FieldsetMembers<F, ErrorOf<Nested>>),
    Nested
  >;
}

export type SubmissionSchemaConfig<Kind extends ValidatedKind, Known, S extends StandardSchemaV1 | undefined, F, X, Props, Result, Args, Defaults, Read, Nested extends RejectKind> = {
  readonly schema?: S;
  readonly fields?: F;
  readonly extraFields?: X;
  // The rest only checks these three. Not `Omit`, through which the handler would still get the smaller context.
} & Pick<SchemaConfig<Kind["options"], Known, S, F, X, Props, Result, Read>, "schema" | "fields" | "extraFields" | "defaultValues"> &
  OptionsFor<Kind["options"], FieldsetInput<FormFields<S, F, X, Known, Read>>, FormOutput<S, F, X, Known>, Props, SuccessOf<Result>> &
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
export interface SubmissionSchemaDefine<Kind extends ValidatedKind, Known, Args, Read, Nested extends RejectKind = false> {
  readonly "~rowErrors": RowErrorsOf<Nested, SubmissionSchemaDefine<Kind, Known, Args, Read, true>>;
  /** Only a type, as in `SubmissionDefine`. */
  readonly "~submitted"?: { readonly from: "schema"; readonly base: Kind; readonly known: Known; readonly read: Read; readonly args: Args; readonly nested: Nested };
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
    SchemaFormMembers<Kind, S, FormFields<S, F, X, Known, Read>, FormOutput<S, F, X, Known>, ErrorOf<Nested>>,
    Nested
  >;
}

// `D` isn't limited to functions, for the reason `NeedsFields` gives.
/** The define function after a submission step, or never for what can't have one. */
type WithSubmission<D, Args, Nested extends RejectKind = false> = D extends { readonly "~validated": infer Kind extends ValidatedKind }
  ? SubmissionValidatedDefine<Kind, Args, Nested>
  : "~rows" extends keyof D
    ? SubmissionRowsDefine<OthersOf<D>, Args, Nested>
    : "~others" extends keyof D
      ? SubmissionFieldsDefine<OthersOf<D>, Args, Nested>
      : D extends AnyDefine
        ? SubmissionDefine<OptionsOf<D>, Args, Nested>
        : // It has no property to tell it by, so this infers from the alias.
          D extends SchemaDefine<infer Kind, infer Known, infer Read>
          ? SubmissionSchemaDefine<Kind, Known, Args, Read, Nested>
          : never;

type EarlierOptions<D> = D extends { readonly "~validated": infer Kind extends ValidatedKind }
  ? Kind["options"]
  : "~others" extends keyof D
    ? OthersOf<D>
    : D extends AnyDefine
      ? OptionsOf<D>
      : D extends SchemaDefine<infer Kind, unknown, unknown>
        ? Kind["options"]
        : ConfigOption;

/** `unknown` when `D` is a define function without a submission step or an option of the step's name. */
type CheckDefine<D> = "~baseUI" extends keyof D ? WithoutUI : [WithSubmission<D, undefined>] extends [never]
  ? OptionError<"Add one submission step, after every other step of the define function. For both intent and reject, use withSubmission.">
  : CheckFree<SubmitDefaultsOption, EarlierOptions<D>>;

/** The step that `withSubmission` and `withReject` are. */
export type SubmissionStep<Args, Nested extends RejectKind = false> = <D extends object>(define: D & CheckDefine<D>) => WithSubmission<D, Args, Nested>;

interface LooseConfig extends DefinitionConfig<unknown, unknown, unknown, unknown> {
  readonly submitDefaults?: object;
}

type Attempt = Parameters<IntentWiring<unknown, unknown[]>["context"]>[0];

/**
 * Makes the define function of a submission step. `connect` and `rest` are all that differs between
 * the steps, so a form made with `withIntent` ships neither `connectSteps` nor the code of a rejection.
 */
function wire(
  define: unknown,
  intentOf: (config: LooseConfig) => (args?: object) => unknown,
  connect: ConnectSteps,
  rest: () => object,
): unknown {
  // The steps' types keep the config's, and a base passes on the keys it doesn't know.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = configOption<SubmitDefaultsOption>("submitDefaults")(define as typeof defineForm) as unknown as typeof defineForm;
  return (config: LooseConfig | ((props: unknown) => LooseConfig)) => {
    // Always a callback, so each instance of a static config gets its own copy of the defaults.
    const definition = base((props: unknown) => {
      const own = typeof config === "function" ? config(props) : config;
      return { ...own, "~submission": { ...rest(), intent: intentOf(own) } };
    });
    const connected = prepareMount(definition, (options) => ({ ...options, connect }));
    return { ...connected, "~features": { mount: connected["~mount"], setups: [] } };
  };
}

// Without defaults, `SubmitCall` asks each call for whole arguments.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const argumentsOf = ({ submitDefaults }: LooseConfig) => submissionArguments(submitDefaults as object);

const rejecting = () => ({
  ...trackRejected(),
  place: placeErrors<Record<string, unknown>, FormError>,
  // A wrapper, because an engine's `reject` may need its `this`. It returns undefined when it placed nothing.
  context: (attempt: Attempt) => ({ intent: attempt.intent, reject: (errors?: never) => attempt.reject(errors) ?? { applied: [], unapplied: [] } }),
});

const addArguments = (define: unknown) => wire(define, argumentsOf, connectSteps, rejecting);

const intentOnly = () => ({ context: ({ intent }: Attempt) => ({ intent }) });
const nothing = () => undefined;

/** `connectSteps` for a form whose only step is `withIntent`. A feature puts the whole one in its place. */
const connectIntent: ConnectSteps = ({ "~submission": wiring }, state) => ({
  state,
  // `connect` is only set on a definition that this step wired.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  intent: wiring?.intent as (...call: unknown[]) => unknown,
  reading: nothing,
  resetting: nothing,
  hooks: { context: wiring?.context },
});

/**
 * `withSubmission` without `reject`. It can't be combined with `withReject`. `onSubmit` gets the attempt's `intent`, and `submit` and
 * `submitDefaults` work as they do there. A form made with it ships no code for a rejection, so
 * use it when the handler never puts a server's errors on the fields.
 *
 * ```ts
 * const definePost = pipe(define, withIntent<{ action: "draft" | "publish" }>());
 * const post = definePost({
 *   defaultValues: { title: "" },
 *   submitDefaults: { action: "draft" },
 *   onSubmit: (values, { intent }) => save(values, intent.action),
 * });
 * ```
 *
 * `withRowErrors` can't follow it. Features can, as after `withSubmission`.
 */
export function withIntent<Args extends object = never>(
  ...missing: [Args] extends [never] ? [message: "Write the arguments' type."] : []
): SubmissionStep<Args, "none">;
export function withIntent(): unknown {
  return (define: unknown) => wire(define, argumentsOf, connectIntent, intentOnly);
}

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
 *     if (saved.errors) return reject(saved.errors);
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

/** `withSubmission` for a form whose `submit` takes nothing. Its `onSubmit` gets `reject` and an undefined `intent`. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const withReject = ((define: unknown) => wire(define, () => nothing, connectSteps, rejecting)) as SubmissionStep<undefined>;
