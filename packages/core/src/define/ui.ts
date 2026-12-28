import { hasOwn, isPlainObject } from "../internal/equality.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import type { FieldsetHandles, FieldsetMembers, NestedMembers } from "../fields/nested-handles.js";
import type { FieldState, StateHandle } from "../internal/field-handle.js";
import { misuse } from "../misuse.js";
import type { AnyDefinition, DefinitionConfig, InputOf } from "./definition.js";
import type { ConfigOption, ExtendedDefinition, OptionError, OptionsFor } from "./extension.js";
import type { BlurOf, NestedBlur, TimedHandle, TimedHandles, TimedMembers } from "./field-timing.js";
import type { FormFrom, MountableDefinition } from "./with-feature.js";
import type { FieldsConfig, FieldsDefinition, FieldsOption } from "./with-fields.js";
import type { FieldsetError, OutputConfig } from "./with-output.js";
import type { FormRows, RowsDefinition } from "./with-rows.js";
import type { FormFields, FormOutput, SchemaConfig, SchemaDefine, SchemaFieldsInput, SchemaFormDefinition, SchemaFormMembers, SchemaPart } from "./with-schema.js";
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
import type { OthersOf, RowsMember, TimedDefinition, ValidatedDefinition, ValidatedKind, ValidatedMembers } from "./with-validation.js";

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

/** What a view has from the field's state and from its element. The rest is the handle's. */
type StateKey = keyof FieldState<unknown>;
// Type aliases, since a consumer's declarations write them out. An interface would have to be exported for that.
type ViewIds = {
  readonly id: string;
  readonly errorId: string;
  readonly descriptionId: string;
};

/** The errors of the handles that a form's `field` returns. */
type HandleError<H> = [H] extends [{ get(this: void): FieldState<unknown, infer E> }] ? E : never;
type NestedAt<F, K, E, Extra = unknown> = K extends keyof F ? NestedMembers<F[K], E, Extra> : unknown;

/**
 * What a form's `field`, of the type `F`, returns for the name `K` of a value `T`. TypeScript can't
 * apply the type of a generic function to one key, so this takes the fieldset from the function's alias.
 */
type HandleAt<F, K, T> = F extends (key: never) => infer H
  ? // In tuples, since it is the union of the handles of all fields.
    [H] extends [{ readonly pending: unknown }]
    ? TimedHandle<T> & (F extends TimedHandles<infer Fields> ? NestedAt<Fields, K, FieldsetError, NestedBlur> : unknown)
    : StateHandle<T, HandleError<H>> & (F extends FieldsetHandles<infer Fields, infer E> ? NestedAt<Fields, K, E> : unknown)
  : StateHandle<T>;

/** The view that an adapter makes of a handle. */
type ViewOf<H extends { get(this: void): unknown }> = H & ReturnType<H["get"]> & ViewIds & { readonly handle: H };

/** The names of the fields whose view is the `View` that a component takes. */
type MatchingName<V, Form, View> = Form extends { readonly field: infer F }
  ? { [K in keyof V & string]-?: [ViewOf<HandleAt<F, K, V[K]>>] extends [View] ? K : never }[keyof V & string]
  : never;

/** A handle whose view is a `View`, such as one of a row, so with its errors and what it writes. */
type MatchingHandle<View> = 0 extends 1 & View
  ? LooseHandle<unknown>
  : LooseHandle<Pick<View, keyof View & StateKey>> &
      Omit<View, StateKey | keyof ViewIds | "handle"> &
      (View extends { readonly handle: infer Handle } ? Handle : unknown);
type LooseHandle<State> = {
  readonly key: string;
  readonly get: (this: void) => FieldState<unknown, unknown> & State;
  readonly subscribe: (this: void, listener: () => void) => () => void;
};

/** For each member of a union of props, so that it stays one. */
type BoundFieldProps<V, Form, P> = P extends unknown
  ? Omit<P, "field" | "name"> & FieldTarget<V, Form, P extends { readonly field?: infer View } ? View : unknown>
  : never;
type FieldTarget<V, Form, View> =
  | { readonly field: MatchingHandle<View>; readonly name?: never }
  | { readonly name: MatchingName<V, Form, View>; readonly field?: never };
type BoundField<V, Form, Component> = Component extends (props: infer P) => infer R ? (props: BoundFieldProps<V, Form, P>) => R : never;

/** The members of a union of props whose `form` can be a `Form`, without it. `Others` are the components beside this one. */
type FittingProps<P, Form, Others> = P extends unknown
  ? P extends { readonly form?: infer Needed }
    ? [Form] extends [Needed] ? Omit<P, "form"> : [Form & Others] extends [Needed] ? Omit<P, "form"> : never
    : Omit<P, "form">
  : never;
type LacksForm<Name> = OptionError<`The form doesn't fit the UI component "${Name & string}". Check that the types of its fields match and that the definition has the features the component needs.`>;
type BoundComponent<Name, Component, Form, Others> = Component extends (props: infer P) => infer R
  ? [FittingProps<P, Form, Others>] extends [never] ? LacksForm<Name> : (props: FittingProps<P, Form, Others>) => R
  : never;

/** The components as another one can use them. Whether they fit the form is checked on their own. */
type OtherComponents<V, Form, U> = {
  readonly [K in keyof Entries<U, "fields">]: BoundField<V, Form, Entries<U, "fields">[K]>;
} & {
  readonly [K in keyof Entries<U, "components">]: Entries<U, "components">[K] extends (props: infer P) => infer R
    ? (props: P extends unknown ? Omit<P, "form"> : never) => R
    : never;
};
type BoundComponents<V, Form, U> = {
  readonly [K in keyof Entries<U, "components">]: BoundComponent<K, Entries<U, "components">[K], Form, OtherComponents<V, Form, U>>;
};

/**
 * Component props left for the caller after the adapter supplies the field or form. `Form` is the form that
 * the adapter makes. A component that needs more than it has is an error in place of the component.
 */
export type BoundUI<D, Form = D extends MountableDefinition ? FormFrom<D> : never> = D extends AnyDefinition & { readonly "~ui": infer U }
  ? { readonly [K in keyof Entries<U, "fields">]: BoundField<InputOf<D>, Form, Entries<U, "fields">[K]> } & BoundComponents<InputOf<D>, Form, U>
  : {};

/**
 * `unknown` when a `Form` of `D` has what each of its components needs. An adapter checks it when it makes the
 * form, since a feature can be added after `withUI`.
 */
export type CheckUI<D, Form> = D extends AnyDefinition & { readonly "~ui": infer U } ? CheckComponents<BoundComponents<InputOf<D>, Form, U>> : unknown;
type CheckComponents<Bound> = [Extract<Bound[keyof Bound], OptionError<string>>] extends [never] ? unknown : Extract<Bound[keyof Bound], OptionError<string>>;

type Meta<U> = { readonly "~ui": U; readonly "~bindUI": (form: object) => void };
type Attached<D, U> = D extends Meta<infer Previous> ? Omit<D, keyof Meta<unknown>> & Meta<ExtendedUI<Previous, U>> : D & Meta<U>;
type Config<C, Props, Local> =
  | (C & { readonly ui?: Local })
  | ((props: Props) => C & { readonly ui?: OptionError<"A callback runs for each form, whose UI is the definition's. Use withUI on the definition."> });

/** `Without` refuses what another signature takes. */
export interface UIValuesFactory<U, Options extends ConfigOption, Without = unknown> {
  <V, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<Without & DefinitionConfig<V, V, Props, Result> & OptionsFor<Options, V, V, Props, Result>, Props, Local>,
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
  <M extends SchemaFieldsInput, Props = undefined, Result = undefined, Local extends FormUI = {}>(
    config: Config<SchemaConfig<K["options"], Known, M, Props, Result, Read>, Props, Local>,
  ): SchemaFormDefinition<K, SchemaPart<M>, FormFields<M, Known, Read>, FormOutput<M, Known>, Props, Result> & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionFactory<U, Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  <V extends object, Output = V, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionValuesConfig<Options, V, Output, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): SubmissionDefinition<Options, V, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested> & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionFieldsFactory<U, Options extends ConfigOption, Args, Nested extends RejectKind = false> {
  <V extends object, Output = V, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionValuesConfig<Options, V, Output, Props, Result, Args, Defaults, Nested> & { readonly fields?: undefined }, Props, Local>,
  ): SubmissionDefinition<Options, V, Output, Props, Result, Args, SubmitCall<Args, Defaults>, object, Nested> & Meta<ExtendedUI<U, Local>>;
  // Last, as in `FieldsDefine`.
  <F extends Fieldset, Output = FieldsetInput<F>, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionFieldsConfig<Options, F, Output, Props, Result, Args, Defaults, Nested>, Props, Local>,
  ): SubmissionDefinition<Options & FieldsOption<F>, FieldsetInput<F>, Output, Props, Result, Args, SubmitCall<Args, Defaults>, FieldsetMembers<F>, Nested> &
    Meta<ExtendedUI<U, Local>>;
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
    RowsMember<F, K["rows"], BlurOf<K["timed"]>> & (K["timed"] extends true ? TimedMembers<F> : ValidatedMembers<F>), Nested
  > & Meta<ExtendedUI<U, Local>>;
}

export interface UISubmissionSchemaFactory<U, K extends ValidatedKind, Known, Args, Read, Nested extends RejectKind> {
  <M extends SchemaFieldsInput, Props = undefined, Result = undefined, Defaults extends DefaultsFor<Args> = undefined, Local extends FormUI = {}>(
    config: Config<SubmissionSchemaConfig<K, Known, M, Props, Result, Args, Defaults, Read, Nested>, Props, Local>,
  ): ValidatedSubmissionDefinition<
    K["options"] & FieldsOption<FormFields<M, Known, Read>>, FieldsetInput<FormFields<M, Known, Read>>, FormOutput<M, Known>,
    Props, Result, Args, SubmitCall<Args, Defaults>,
    SchemaFormMembers<K, SchemaPart<M>, FormFields<M, Known, Read>, FormOutput<M, Known>>, Nested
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
  : "~others" extends keyof D ? UIValuesFactory<U, OthersOf<D>, { readonly fields?: undefined }> & UIFieldsFactory<U, OthersOf<D>, false>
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
