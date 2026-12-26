import type { FormError } from "../errors.js";
import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import type { FormState } from "../internal/form-state.js";
import { submissionArguments, type SingleShape } from "../submission/arguments.js";
import { placeErrors, type ErrorPlacement, type SubmittedErrors } from "../submission/place.js";
import { trackRejected, type RejectedErrors } from "../submission/rejected.js";
import { recordSent } from "../submission/sent.js";
import type { AnyDefinition, Definition, DefinitionConfig, defineForm, ResolveArgs, ResolvedDefinition, SubmitContext } from "./definition.js";
import { configOption, type AnyDefine, type CheckFree, type ConfigOption, type OptionsFor, type OptionsOf } from "./extension.js";
import type { OutputSubmissionDefine } from "./output-submission.js";
import type { FieldsConfig, FieldsOption } from "./with-fields.js";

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

/** A definition whose `submit` takes `Call` and whose `onSubmit` gets `Intent`. Mount it with `mountForm`. */
export interface SubmissionDefinition<Options extends ConfigOption, Input extends object, Output, Props, Result, Intent, Call extends readonly unknown[]>
  extends Pick<Definition<Input, Output, Props, Result>, "~types"> {
  /** Returns the config for one new instance, as `Definition` does. */
  readonly resolve: (...args: ResolveArgs<Props>) => ResolvedDefinition<Input, Output, Props, Result, SubmissionContext<Input, Props, Intent>> & {
    readonly "~submission": SubmissionWiring<Input, Intent, Call>;
  } & OptionsFor<Options, Input, Output, Props, Result>;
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

type SubmissionFieldsConfig<Options extends ConfigOption, F extends Fieldset, Output, Props, Result, Args, Defaults> = FieldsConfig<
  Options,
  F,
  Props,
  Result,
  Output,
  SubmissionContext<FieldsetInput<F>, Props, Args>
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

/** What `withOutput` returns. It isn't an `AnyDefine`, since an option step would lose the output's type. */
interface AnyOutputDefine {
  (config: never): AnyDefinition;
  readonly "~output": ConfigOption;
}

type EarlierOptions<D extends AnyDefine | AnyOutputDefine> = D extends AnyOutputDefine
  ? D["~output"]
  : D extends AnyDefine
    ? OptionsOf<D>
    : never;

type WithSubmission<D extends AnyDefine | AnyOutputDefine, Args> = D extends AnyOutputDefine
  ? OutputSubmissionDefine<D["~output"], Args>
  : "~others" extends keyof D
    ? SubmissionFieldsDefine<NonNullable<D["~others"]> & ConfigOption, Args>
    : SubmissionDefine<EarlierOptions<D>, Args>;

type SubmissionStep<Args> = <D extends AnyDefine | AnyOutputDefine>(
  define: D & CheckFree<SubmitDefaultsOption, EarlierOptions<D>>,
) => WithSubmission<D, Args>;

interface LooseConfig extends DefinitionConfig<unknown, unknown, unknown, unknown> {
  readonly submitDefaults?: object;
}

function wire(define: unknown, intentOf: (config: LooseConfig, values: () => object) => (args?: object) => unknown): unknown {
  // The steps' types keep the config's, and a base passes on the keys it doesn't know.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = configOption<SubmitDefaultsOption>("submitDefaults")(define as typeof defineForm) as unknown as typeof defineForm;
  return (config: LooseConfig | ((props: unknown) => LooseConfig)) =>
    // Always a callback, so each instance of a static config gets its own copy of the defaults.
    base((props: unknown) => {
      const own = typeof config === "function" ? config(props) : config;
      const rejected = trackRejected();
      let read: () => { readonly values: object };
      return {
        ...own,
        "~submission": {
          ...rejected,
          // `mountForm` calls this once, before anyone can submit.
          track<V, E>(form: FormState<V, E>) {
            // The mount functions take only definitions whose values are an object.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            read = form.get as unknown as typeof read;
            return rejected.track(form);
          },
          intent: intentOf(own, () => read().values),
          place: placeErrors<Record<string, unknown>, FormError>,
        },
      };
    });
}

const addArguments = (define: unknown) =>
  wire(define, ({ submitDefaults }, values) => {
    // Without defaults, `SubmitCall` asks each call for whole arguments.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const resolve = submissionArguments(submitDefaults as object);
    return (args) => {
      const intent = resolve(args);
      recordSent(intent, values());
      return intent;
    };
  });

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
 * const define = pipe(defineForm, withSubmission<SaveArguments>());
 * const post = define(({ action }: { action: "draft" | "publish" }) => ({
 *   defaultValues: { title: "" },
 *   submitDefaults: { action, notify: false },
 *   onSubmit: async (values, { intent, reject }) => {
 *     const saved = await save(values, intent.action);
 *     if (saved.errors) reject(saved.errors);
 *     return saved.id;
 *   },
 * }));
 * const { form } = mountForm({ definition: post, engine: createSubmissionEngine }, { action: "draft" });
 * await form.submit({ action: "publish" }); // notify stays false.
 * ```
 *
 * If `onSubmit` takes something else than the form holds, annotate its first
 * parameter. `mountForm` then requires a `validate` that makes it.
 *
 * After `withOutput`, `onSubmit` gets the fields' output instead, and
 * `mountFields` makes the form. `withRowErrors` can then follow it, so that
 * `reject` also takes the fields in rows and groups. No other step can, since
 * it would lose the types. In a config, custom options with callbacks go after
 * `onSubmit`, or TypeScript can't infer its result.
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
