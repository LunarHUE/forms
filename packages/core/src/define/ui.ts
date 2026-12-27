import { hasOwn, isPlainObject } from "../internal/equality.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { RowFieldHandle } from "../fields/keyed-rows.js";
import type { FieldsetMembers } from "../fields/nested-handles.js";
import type { StateHandle } from "../internal/field-handle.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { AnyDefinition, DefinitionConfig, InputOf } from "./definition.js";
import type { ConfigOption, ExtendedDefinition, OptionError, OptionsFor } from "./extension.js";
import type { BlurOf, TimedMembers } from "./field-timing.js";
import type { FieldsConfig, FieldsDefinition, FieldsOption } from "./with-fields.js";
import type { OutputConfig } from "./with-output.js";
import type { FormRows, RowsDefinition } from "./with-rows.js";
import type { FormFields, FormOutput, SchemaConfig, SchemaDefine, SchemaFieldset, SchemaFormDefinition, SchemaFormMembers } from "./with-schema.js";
import type {
  DefaultsFor,
  ErrorOf,
  RejectKind,
  SubmissionDefinition,
  SubmissionFieldsConfig,
  SubmissionSchemaConfig,
  SubmissionValidatedConfig,
  SubmissionValuesConfig,
  SubmitCall,
  SubmittedKind,
  ValidatedSubmissionDefinition,
} from "./with-submission.js";
import type { OthersOf, RowsMember, TimedDefinition, ValidatedDefinition, ValidatedKind } from "./with-validation.js";

/** Shared component declarations. Each adapter supplies its own renderer. */
export interface FormUI {
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly components?: Readonly<Record<string, unknown>>;
}

type Entries<U, K extends keyof FormUI> = K extends keyof U ? NonNullable<U[K]> : {};
type Merge<A, B> = Omit<A, keyof B> & B;
export type ExtendedUI<A, B> = { readonly [K in keyof Required<FormUI>]: Merge<Entries<A, K>, Entries<B, K>> };

export function createFormUI<const U extends FormUI>(ui: U): U {
  return ui;
}

/** Later registrations replace earlier ones within their category. */
export function extendFormUI<A extends FormUI, B extends FormUI>(base: A, extra: B): ExtendedUI<A, B> {
  const ui = {
    fields: { ...base.fields, ...extra.fields },
    components: { ...base.components, ...extra.components },
  };
  for (const key of Object.keys(ui.fields)) {
    if (hasOwn(ui.components, key)) throw misuse(`Duplicate UI component "${key}".`);
  }
  // Spreading a generic record loses its literal keys.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return ui as ExtendedUI<A, B>;
}

type ValueOf<H> = H extends { readonly value: infer V } ? V : unknown;
type Writes<H> = H extends { setValue: (value: infer W) => void } ? W : never;
type MatchingKey<V, H> = {
  [K in keyof V]-?: V[K] extends ValueOf<H> ? [Writes<H>] extends [V[K]] ? K : never : never;
}[keyof V] & string;
type FieldTarget<D extends AnyDefinition, H> =
  | { readonly field: H extends { readonly handle: infer Handle } ? Handle : StateHandle<ValueOf<H>> | RowFieldHandle<ValueOf<H>>; readonly name?: never }
  | { readonly name: MatchingKey<InputOf<D>, H>; readonly field?: never };

type BoundField<D extends AnyDefinition, Component> = Component extends (props: infer P) => infer R
  ? (props: Omit<P, "field" | "name"> & FieldTarget<D, P extends { field: infer H } ? H : unknown>) => R
  : never;
type BoundComponent<Component> = Component extends (props: infer P) => infer R ? (props: Omit<P, "form">) => R : never;
type Bindings<D extends AnyDefinition, Fields, Components> = {
  readonly [K in keyof Fields]: BoundField<D, Fields[K]>;
} & { readonly [K in keyof Components]: BoundComponent<Components[K]> };

/** Component props left for the caller after the adapter supplies the field or form. */
export type BoundUI<D> = D extends AnyDefinition & { readonly "~ui": infer U }
  ? Bindings<D, Entries<U, "fields">, Entries<U, "components">>
  : {};

type Meta<U> = { readonly "~ui": U; readonly "~bindUI": (form: object) => void };
type Attached<D, U> = D extends Meta<infer Previous> ? Omit<D, keyof Meta<unknown>> & Meta<ExtendedUI<Previous, U>> : D & Meta<U>;
type Config<C, Props, Local> =
  | (C & { readonly ui?: Local })
  | ((props: Props) => C & { readonly ui?: OptionError<"A callback runs for each form, whose UI is the definition's. Use withUI on the definition."> });

export interface UIValuesFactory<U, Options extends ConfigOption> {
  <V, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<DefinitionConfig<V, V, Props, Result> & OptionsFor<Options, V, V, Props, Result>, Props, Local>,
  ): ExtendedDefinition<Options, V, V, Props, Result> & Meta<ExtendedUI<U, Local>>;
}

export interface UIFieldsFactory<U, Options extends ConfigOption, Rows extends boolean> {
  <F extends Fieldset, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<FieldsConfig<Options, F, Props, Result>, Props, Local>,
  ): (Rows extends true ? RowsDefinition<Options, F, Props, Result> : FieldsDefinition<Options, F, Props, Result>) & Meta<ExtendedUI<U, Local>>;
}

export interface UICheckedFactory<U, K extends ValidatedKind> {
  <F extends Fieldset, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<OutputConfig<K["options"], F, Props, Result>, Props, Local>,
  ): (K["timed"] extends true
    ? TimedDefinition<K["options"], F, Props, Result, K["rows"]>
    : ValidatedDefinition<K["options"], F, Props, Result, K["rows"]>) & Meta<ExtendedUI<U, Local>>;
}

export interface UISchemaFactory<U, K extends ValidatedKind, Known, Read> {
  <S extends StandardSchemaV1 | undefined = undefined, F extends SchemaFieldset = {}, X extends SchemaFieldset = {}, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<SchemaConfig<K["options"], Known, S, F, X, Props, Result, Read>, Props, Local>,
  ): SchemaFormDefinition<K, S, FormFields<S, F, X, Known, Read>, FormOutput<S, F, X, Known>, Props, Result> & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionFactory<U, Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  <V extends object, Output = V, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionValuesConfig<Options, V, Output, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): SubmissionDefinition<Options, V, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested> & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionFieldsFactory<U, Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  <F extends Fieldset, Output = FieldsetInput<F>, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): SubmissionDefinition<Options & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result, Args, SubmitCall<Args, Defaults>, FieldsetMembers<F>, Nested> &
    Meta<ExtendedUI<U, Local>>;
  <V extends object, Output = V, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionValuesConfig<Options, V, Output, Props, Result, Args, Defaults, Nested> & { readonly fields?: undefined }, Props, Local>,
  ): SubmissionDefinition<Options, V, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested> & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionRowsFactory<U, Options extends ConfigOption, Args, Nested extends RejectKind> {
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionFieldsConfig<Options, F, FieldsetInput<F>, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): SubmissionDefinition<
    Options & FieldsOption<F>, FieldsetInput<F>, FieldsetInput<F>, Props, Result, Args, SubmitCall<Args, Defaults>,
    { readonly rows: FormRows<F> } & FieldsetMembers<F, ErrorOf<Nested>>, Nested
  > & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionCheckedFactory<U, K extends ValidatedKind, Args, Nested extends RejectKind> {
  <F extends Fieldset, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionValidatedConfig<K["options"], F, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): ValidatedSubmissionDefinition<
    K["options"] & FieldsOption<F>, FieldsetInput<F>, FieldsetOutput<F>, Props, Result, Args, SubmitCall<Args, Defaults>,
    RowsMember<F, K["rows"], BlurOf<K["timed"]>> & (K["timed"] extends true ? TimedMembers<F> : FieldsetMembers<F, ErrorOf<Nested>>), Nested
  > & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionSchemaFactory<U, K extends ValidatedKind, Known, Args, Read, Nested extends RejectKind> {
  <
    S extends StandardSchemaV1 | undefined = undefined, F extends SchemaFieldset = {}, X extends SchemaFieldset = {},
    Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {},
  >(
    config: Config<SubmissionSchemaConfig<K, Known, S, F, X, Props, Result, Args, Defaults, Read, Nested>, Props, Local>,
  ): ValidatedSubmissionDefinition<
    K["options"] & FieldsOption<FormFields<S, F, X, Known, Read>>, FieldsetInput<FormFields<S, F, X, Known, Read>>, FormOutput<S, F, X, Known>,
    Props, Result, Args, SubmitCall<Args, Defaults>,
    SchemaFormMembers<K, S, FormFields<S, F, X, Known, Read>, FormOutput<S, F, X, Known>, ErrorOf<Nested>>, Nested
  > & Meta<ExtendedUI<U, Local>>;
}

/** The factory after a submission step. Each of them says in `~submitted` what it was made from. */
type SubmissionFactory<S extends SubmittedKind, U> =
  S extends { readonly from: "schema"; readonly base: infer K extends ValidatedKind; readonly known: infer Known; readonly read: infer Read }
    ? UISubmissionSchemaFactory<U, K, Known, S["args"], Read, S["nested"]>
    : S extends { readonly from: "validation"; readonly base: infer K extends ValidatedKind }
      ? UISubmissionCheckedFactory<U, K, S["args"], S["nested"]>
      : S extends { readonly from: infer From; readonly base: infer Options extends ConfigOption }
        ? From extends "rows" ? UISubmissionRowsFactory<U, Options, S["args"], S["nested"]>
          : From extends "fields" ? UISubmissionFieldsFactory<U, Options, S["args"], S["nested"]>
          : UISubmissionFactory<U, Options, S["args"], S["nested"]>
        : never;

/** A define function of your own. Its config can have `ui` too when it is one object without a `ui` of its own. */
type CustomFactory<D, U> = D extends (...args: infer Args) => infer R
  ? Args extends readonly [infer C extends object]
    ? <Local extends FormUI = {}>(config: C & { readonly ui?: Local }) => Attached<R, ExtendedUI<U, Local>>
    : (...args: Args) => Attached<R, U>
  : never;

type Factory<D, U> = D extends { readonly "~validated": infer K extends ValidatedKind } ? UICheckedFactory<U, K>
  : D extends { readonly "~submitted"?: infer S extends SubmittedKind } ? SubmissionFactory<S, U>
  : "~rows" extends keyof D ? UIFieldsFactory<U, OthersOf<D>, true>
  : "~others" extends keyof D ? UIFieldsFactory<U, OthersOf<D>, false> & UIValuesFactory<U, OthersOf<D>>
  : "optionNames" extends keyof D ? UIValuesFactory<U, D extends { readonly "~options"?: infer O extends ConfigOption } ? O : ConfigOption>
  : D extends SchemaDefine<infer K, infer Known, infer Read> ? UISchemaFactory<U, K, Known, Read>
  : CustomFactory<D, U>;

/**
 * Only types. A second `withUI` starts again from the first one's define function. An alias, which a
 * consumer's declarations write out, so that nothing has to export it.
 */
type Base<D, U> = { readonly "~baseUI": U; readonly "~baseDefine": D };
type UIFactory<D, U> = Factory<D, U> & Base<D, U>;
export type WithUI<D, U> = D extends AnyDefinition ? Attached<D, U>
  : D extends Base<infer Original, infer Previous> ? UIFactory<Original, ExtendedUI<Previous, U>>
  : UIFactory<D, U>;

/**
 * `unknown` when `withUI` can keep the types of `D`. TypeScript reads a generic function of your own as if
 * its parameters were their constraints, and only the last of several signatures.
 */
type CheckSource<D> = D extends AnyDefinition | Base<unknown, unknown> ? unknown
  : "~validated" extends keyof D ? unknown
  : "~submitted" extends keyof D ? unknown
  : "~others" extends keyof D ? unknown
  : "optionNames" extends keyof D ? unknown
  : D extends SchemaDefine<ValidatedKind, infer _Known, infer _Read> ? unknown
  : D extends (...args: infer Args) => infer R
    ? [R] extends [AnyDefinition]
      ? ((...args: Args) => R) extends D
        ? Args extends readonly [{ readonly ui?: infer _Own }] ? "ui" extends keyof Args[0] ? OptionError<"withUI takes the config's ui, so the function can't have its own."> : unknown : unknown
        : OptionError<"Use withUI inside a generic or overloaded define function, or on the definition it returns.">
      : OptionError<"withUI takes a definition, or a function that returns one.">
    : OptionError<"withUI takes a definition, or a function that returns one.">;

type Binder = (form: object, ui: FormUI) => void;
type FactoryRuntime = (...args: readonly unknown[]) => object;

/** Adapter entry point. Only a definition using UI retains the framework's binder. */
export function makeWithUI(bind: Binder): UIBuilder {
  // The definition may have components already, from an earlier `withUI` or from inside a function of your own.
  const attach = (definition: { readonly "~ui"?: FormUI }, added: FormUI) => {
    const ui = extendFormUI(definition["~ui"] ?? {}, added);
    return { ...definition, "~ui": ui, "~bindUI": (form: object) => { bind(form, ui); } };
  };
  const step = (added: FormUI = {}) => (source: FactoryRuntime | object) => {
    if (typeof source !== "function") return attach(source, added);
    // `CheckSource` allows only functions that return a definition.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const define = source as FactoryRuntime;
    return (...args: readonly unknown[]) => {
      const [config] = args;
      if (!isPlainObject(config) || !hasOwn(config, "ui")) return attach(define(...args), added);
      const { ui: local, ...rest } = config;
      return attach(attach(define(rest), added), local ?? {});
    };
  };
  // The public signatures retain the factory's config inference and the final component names.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return step as unknown as UIBuilder;
}

/**
 * What an adapter's `withUI` is. The step takes a finished definition, or a define function after its last
 * other step. That can be a function of your own, unless it is generic. Such a function uses `withUI` inside.
 */
export type UIBuilder = <U extends FormUI = {}>(ui?: U) => UIStep<U>;

/** A reusable UI registration for a definition or a configured factory. */
export interface UIStep<U extends FormUI> {
  <D extends object>(source: D & CheckSource<D>): WithUI<D, U>;
}
