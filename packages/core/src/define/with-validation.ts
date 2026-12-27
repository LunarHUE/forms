import type { FormError } from "../errors.js";
import type { Field } from "../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { type CellHandle, type Place, places, type TrackedRows } from "../fields/keyed-rows.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { validateFieldset } from "../validation/fieldset.js";
import type { DefinitionInstance } from "./definition.js";
import type { ConfigOption, ExtendedDefinition, OptionError } from "./extension.js";
import type { FieldTimingConnection, FieldTimingSource, TimedMembers } from "./field-timing.js";
import { checkWith } from "./headless.js";
import type { ValidationHooks } from "./with-engine.js";
import type { FieldsConfig, FieldsOption } from "./with-fields.js";
import { checkOutput, type FieldsetError, type OutputConfig } from "./with-output.js";
import type { FormRows, RowsDefine, RowsDefinition } from "./with-rows.js";

/** What `withRows` adds to a form. `Rows` tells whether that step came before the validation. */
export type RowsMember<F extends Fieldset, Rows extends boolean> = Rows extends true ? { readonly rows: FormRows<F> } : object;

/** A definition whose `onSubmit` takes the output of its fields. */
export interface ValidatedDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result, Rows extends boolean = false>
  extends ExtendedDefinition<Options & FieldsOption<F>, FieldsetInput<F>, FieldsetOutput<F>, Props, Result> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: RowsMember<F, Rows> };
}

/** What a validation step tells `withSchema` about the define function it made. */
export interface ValidatedKind {
  readonly options: ConfigOption;
  readonly rows: boolean;
  readonly timed: boolean;
}

/** A define function that needs `fields` and gives `onSubmit` the output of the checks on every submit. */
export interface ValidatedDefine<Options extends ConfigOption, Rows extends boolean = false> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
  ): ValidatedDefinition<Options, F, Props, Result, Rows>;
  /** Only a type. It is never set at runtime. */
  readonly "~validated": { readonly options: Options; readonly rows: Rows; readonly timed: false };
}

/** A definition whose forms also check their fields on edits and blurs. */
export interface TimedDefinition<Options extends ConfigOption, F extends Fieldset, Props, Result, Rows extends boolean = false>
  extends ValidatedDefinition<Options, F, Props, Result, Rows> {
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: RowsMember<F, Rows> & TimedMembers<F> };
}

/** `ValidatedDefine` for forms with timed checks. */
export interface TimedDefine<Options extends ConfigOption, Rows extends boolean = false> {
  <F extends Fieldset, Props = undefined, Result = undefined>(
    config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
  ): TimedDefinition<Options, F, Props, Result, Rows>;
  /** Only a type. It is never set at runtime. */
  readonly "~validated": { readonly options: Options; readonly rows: Rows; readonly timed: true };
}

// `D` isn't limited to functions, since TypeScript would then infer its call signature alone, without its other types.
/** `unknown` when `D` takes `fields` and has no validation yet. */
export type NeedsFields<D> = "~others" extends keyof D
  ? unknown
  : "~validated" extends keyof D
    ? OptionError<"The form already has validation. Use one of withValidation and withTimedValidation.">
    : OptionError<"Add withFields before this step.">;

/** The custom options of `D`, without `fields`. */
export type OthersOf<D> = D extends { readonly "~others"?: infer Options } ? Extract<Options, ConfigOption> : ConfigOption;

/** Whether `withRows` made `D`. */
export type HasRows<D> = "~rows" extends keyof D ? true : false;

/** What `withSchema` puts in a config, when the schema is for the whole form. */
export interface WholeChecks {
  readonly "~checks"?: {
    readonly fields: Fieldset;
    readonly validate: typeof validateFieldset;
    /** Changes the form once it has the members of its timing. */
    readonly finish?: (form: HeadlessMembers) => object;
  };
}

type Values = Record<string, unknown>;
type HeadlessMembers = Parameters<NonNullable<ValidationHooks<Values>["~validation"]["finish"]>>[0];
type RowsOf = (this: void, key: string) => TrackedRows | undefined;

/** What a mounted form connects to its checks. */
interface FormValidation {
  /** Gives it the form's `rows`, which are made after the form that has the checks. Undefined without `withRows`. */
  readonly setRows: (rows: RowsOf | undefined) => void;
  /** Only with a timing. */
  readonly timed?: FormTiming | undefined;
}

interface FormTiming extends Pick<FieldTimingConnection<Fieldset>, "pause"> {
  readonly setBatch: NonNullable<DefinitionInstance["~batch"]>;
}

/** By the form's `get`, since a definition may make another form while it still makes one. */
const validations = new WeakMap<object, FormValidation>();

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

/** Checks the fields on every submit and when `timing` says, and keeps the issues on their rows between checks. */
function validation({ fields, validate, finish = (form) => form }: NonNullable<WholeChecks["~checks"]>, timing: FieldTimingSource | undefined): ValidationHooks<Values>["~validation"] {
  let rowsOf: RowsOf | undefined;
  const setRows = (rows: RowsOf | undefined) => { rowsOf = rows; };
  /** Runs each commit of a timed form. An adapter sets it through `~batch`. */
  let batch: (<T>(fn: () => T) => T) | undefined;
  const setBatch: FormTiming["setBatch"] = (given) => { batch = given; };
  const placeOnRow = (error: FieldsetError): FieldsetError => {
    const { path = [] } = error;
    const key = String(path[0]);
    const rows = rowsOf?.(key);
    const found = rows && findPlace(rows, () => ({ path: [key] }), path, 1);
    const now = found?.();
    return found && now ? placed(error, found, now, path.slice(now.path.length)) : error;
  };
  const follow = (state: FormState<Values>): FormState<Values> => ({
    ...state,
    setValue(key, value, options) {
      // One transaction, so nobody sees the new rows with the old paths.
      state.run(() => {
        // Only the checks and this put issues on the form.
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
  });
  // Typed as flat fields, so that their input is `Values`. The checks read what each field is.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const timed = timing?.(fields as Record<string, Field<unknown>>, placeOnRow, validate);
  return {
    wrapState(state) {
      if (!timed) {
        validations.set(state.get, { setRows });
        return follow(state);
      }
      validations.set(state.get, { setRows, timed: { pause: timed.pause, setBatch } });
      // The checks run after the issues moved with their rows, and all of them write through this `run`.
      return timed.wrapState(follow({ ...state, run: (fn) => (batch ? batch(() => state.run(fn)) : state.run(fn)) }));
    },
    check: checkWith<Values, Values>((form, context) =>
      // The values come from `fields`, and the define function's type checked them.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      checkOutput(form as Pick<FormState<FieldsetInput<Fieldset>>, "get" | "run" | "update">, fields, context as never, timed?.startSubmit, placeOnRow, validate),
    ),
    // The instance disposes the plain form itself, and `connectTiming` the timing.
    finish: (form) => finish(timed ? timed.extend({ form, dispose() {} }).form : form),
  };
}

/** Stops the checks of `instance` while it is disconnected, and for good once it is disposed. */
function connectTiming<I extends DefinitionInstance>(instance: I, timed: FormTiming | undefined): I {
  /** Calls `end`, then stops the checks. Last, since a listener of the cancelled submission may still edit. */
  const stop = (end: () => void) => () => {
    try {
      end();
    } finally {
      timed?.pause(true);
    }
  };
  let disposed = false;
  return {
    ...instance,
    ...(timed && { "~batch": timed.setBatch }),
    connect() {
      if (!disposed) timed?.pause(false);
      instance.connect();
    },
    disconnect: stop(instance.disconnect),
    dispose: stop(() => {
      disposed = true;
      instance.dispose();
    }),
  };
}

/**
 * The step that runs the checks and schemas of `fields` on every submit.
 * Refused values settle the submission as `invalid`. It comes after
 * `withFields`, and after `withRows` in a form that renders rows. Only
 * `withSchema` can follow it.
 *
 * ```ts
 * const defineChecked = pipe(define, withFields, withValidation);
 * const required = validate((value: string) => (value ? undefined : { message: "Required" }));
 * const contact = defineChecked({ fields: { name: field("", required) } });
 *
 * const defineRows = pipe(define, withFields, withRows, withValidation);
 * const team = defineRows({ fields: { members: each({ id: field(""), name: field("", required) }) } });
 * ```
 *
 * Without `withRows`, an `each` field is checked too, and the array's own
 * errors have the paths into its rows from when they were checked. With it, an
 * issue in a row goes on the field it is about, at any depth, and is in that
 * field's `errors` before its user errors. It follows the row and its parents
 * when they move, in the same commit, and goes away with them. An edit keeps it
 * until the next submit, as for any field. An issue about a whole row is only
 * in the errors of the top-level array, and follows the row too.
 *
 * `onSubmit` gets what the schemas return, in new objects and arrays, without
 * the fields whose `submitWhen` is false. The form keeps the values as they
 * were edited, which are also in the context's `input`.
 */
export function withValidation<D extends object>(define: D & NeedsFields<D>): ValidatedDefine<OthersOf<D>, HasRows<D>> {
  // `NeedsFields` checked it. `D` tells whether the forms have `rows`, which `validated` finds out from each form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return validated(define as unknown as RowsDefine<OthersOf<D>>, (instance) => instance) as never;
}

/**
 * `withValidation` that also checks fields on edits and blurs, as the timing
 * says. The form also has `validate`, and the handles of its fields have
 * `handleBlur` and `pending`. It is apart, so that a form checked only on
 * submit doesn't ship what connects the timing.
 *
 * ```ts
 * const defineTimed = pipe(define, withFields, withTimedValidation(fieldTiming()));
 * ```
 *
 * An array is checked as a whole. Edits through its rows count, and the
 * array's own handle has the `handleBlur`. While an adapter has the form
 * disconnected, nothing is checked. The first edit after that checks again.
 */
export function withTimedValidation(
  timing: FieldTimingSource,
): <D extends object>(define: D & NeedsFields<D>) => TimedDefine<OthersOf<D>, HasRows<D>> {
  const step = (define: RowsDefine<ConfigOption>) => validated(define, connectTiming, timing);
  // As above. `finish` gives the form the members that the type adds.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return step as never;
}

/**
 * Makes the define function of both steps. `connect` ties a mounted instance to its checks.
 * `define` is typed as after `withRows`, but may be without that step.
 */
function validated<Options extends ConfigOption>(
  define: RowsDefine<Options>,
  connect: <I extends DefinitionInstance>(instance: I, timed: FormTiming | undefined) => I,
  timing?: FieldTimingSource,
): <F extends Fieldset, Props, Result>(
  config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
) => ValidatedDefinition<Options, F, Props, Result, true> {
  return <F extends Fieldset, Props, Result>(
    config: OutputConfig<Options, F, Props, Result> | ((props: Props) => OutputConfig<Options, F, Props, Result>),
  ): ValidatedDefinition<Options, F, Props, Result, true> => {
    const definition = define<F, Props, Result>((props: Props) => {
      // The steps before this one pass `onSubmit` and the other options on without calling them.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const resolved = (typeof config === "function" ? config(props) : config) as unknown as FieldsConfig<Options, F, Props, Result> & WholeChecks;
      // `define` copies every config key to the instance, and mounts with this one.
      return { ...resolved, "~validation": validation(resolved["~checks"] ?? { fields: resolved.fields, validate: validateFieldset }, timing) };
    });
    const extended = {
      ...definition,
      "~mount": (...props) => {
        const instance = definition["~mount"](...props);
        // The form is a headless one, to which `withRows` adds its tracked rows.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const { get, rows } = instance.form as unknown as { readonly get: object; readonly rows?: RowsOf };
        const made = validations.get(get);
        made?.setRows(rows);
        return connect(instance, made?.timed);
      },
    } satisfies RowsDefinition<Options, F, Props, Result>;
    // As above, only the types of `onSubmit` and the options change.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return extended as unknown as ValidatedDefinition<Options, F, Props, Result, true>;
  };
}
