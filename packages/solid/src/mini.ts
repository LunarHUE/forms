// The ./mini entry: Solid on core's mini store, for a search box or a login
// form. Every member here is in the main entry with the same name, and a
// form moves to it by changing the import. It never imports core's main
// entry or the adapter's own modules, only their types.
import type { Draft, NamedLeafHandle, Nested, TextControl } from "@lunarhue/forms-core";
import {
  createFormsCore,
  type DefinedValue,
  type DefineConfig,
  type FormDefinition,
  type FormError,
  type FormSnapshot,
  type FormStore,
  type LeafPath,
  type NamedAnyFieldHandle,
  type Part,
  type Parts,
  type StandardSchemaV1,
} from "@lunarhue/forms-core/mini";
import { batch, createSignal, disposal, isHydrating, isRenderFunction, isServer, merge, omit } from "#solid";
import { createComponent, createUniqueId, getOwner, onCleanup, runWithOwner, untrack } from "solid-js";
import type { SolidElement } from "./element.js";
import type { ExactFieldApi as FullExactFieldApi, FieldApi as FullFieldApi, FieldTypes } from "./field.js";
import type {
  AnyComponent,
  CheckedFields,
  FieldErrorOf,
  FitPath,
  FormElementProps as FullFormElementProps,
  FormSettings as FullFormSettings,
  FormsOptions as FullFormsOptions,
  NoFieldComponents,
  OwnProps,
  PropsOf,
} from "./forms.js";
import type { TextInputOptions, TextInputProps as FullTextInputProps } from "./input.js";
import type { ValueAt } from "./path.js";

export * from "@lunarhue/forms-core/mini";
export type { NoFieldComponents, TextInputOptions, ValueAt };

/** The members of a mini field object besides its commands. Full's field object has each of them. */
type FieldMembers = "value" | "name" | "errors" | "shownErrors" | "invalid" | "touched" | "errorId" | "text" | "setText" | "~field";

/** The id and commands of a mini field object. Mini binds leaves only, so they are a leaf handle's. */
type CommandMembers = "id" | "setValue" | "handleBlur" | "setErrors";

/**
 * One field as a single object, for a field whose value type is exactly
 * `V`: the members of full's `ExactFieldApi` that mini keeps. Each state
 * member is a getter over one signal, as in full, so don't destructure them.
 */
export type ExactFieldApi<V, E = FormError> = Pick<FullExactFieldApi<V, E>, FieldMembers> & Pick<NamedLeafHandle<V, E>, CommandMembers>;

/**
 * The `field` prop of a field component: the members of full's `FieldApi`
 * that mini keeps. A full field object fits it, so a component written
 * for mini keeps working after the move to the full entry.
 */
export type FieldApi<T, P = never, E = FormError> = Pick<FullFieldApi<T, P, E>, FieldMembers | "~fits"> &
  Pick<NamedLeafHandle<Draft<T>, E>, CommandMembers>;

/** The form snapshot as reactive reads: mini's `FormSnapshot`, each member a getter over one signal. */
export type FormState<I, R> = FormSnapshot<I, R>;

/**
 * Props for the `<form>` element: the members of full's that mini keeps.
 * `ref` turns on `noValidate`, which Solid 1 doesn't set from `novalidate`.
 */
export type FormElementProps = Pick<FullFormElementProps, "id" | "novalidate" | "onSubmit" | "ref">;

/**
 * The app's field components by the name they get on every form. Mini takes
 * plain components only. A `defineField(...)` entry needs the full entry.
 */
export type FieldComponents = Readonly<Record<string, AnyComponent>>;

/** The field object type a registered component's `field` prop asks for. */
type FieldPropOf<C> = PropsOf<C> extends { readonly field: infer A } ? A : never;

/** The plugins a registered component's `field` prop names, as `FieldApi<T, typeof dirty>` does. */
type FieldPluginsOf<C> = FieldPropOf<C> extends { readonly "~field"?: FieldTypes<unknown, unknown, infer N extends string> } ? N : never;

/**
 * Full's checks on `fields`, plus one of mini's own: a component whose
 * `field` prop asks for a member mini's field object lacks, as full's
 * `FieldApi` does, becomes `never`.
 */
type MiniCheckedFields<F extends FieldComponents> = {
  readonly [K in keyof F]: [Exclude<keyof FieldPropOf<F[K]>, keyof FieldApi<unknown>>] extends [never] ? CheckedFields<F>[K] : never;
};

/** Settings for `createForms`: the members of full's that mini keeps. */
export interface FormsOptions<F extends FieldComponents = NoFieldComponents> extends Pick<FullFormsOptions, "subscribe"> {
  /**
   * The app's field components. Each is an ordinary component with a
   * `field: FieldApi<T>` prop and any props of its own, and shows up bound,
   * under the same name, on every form: `<form.TextField name="email" label="Email" />`.
   */
  readonly fields?: F & MiniCheckedFields<F>;
}

/** Per-form settings for `createForm`: the members of full's that mini keeps. */
export type FormSettings = Pick<FullFormSettings, "id">;

/**
 * The arguments `createForm` takes after the definition, as full's: the
 * definition's options unless they are `void`, then per-form settings.
 */
type CreateFormArgs<O> = [O] extends [void] ? [settings?: FormSettings] : [options: O, settings?: FormSettings];

/** Props for `<input>` on a string field: the members of full's that mini keeps. */
export type TextInputProps = Pick<FullTextInputProps, "id" | "name" | "type" | "value" | "onInput" | "onBlur" | "aria-invalid" | "aria-describedby">;

/** What `inputProps` takes: a field object of a string field. */
export type TextFieldLike = Pick<
  FieldApi<string | null | undefined>,
  "value" | "name" | "id" | "errorId" | "shownErrors" | "text" | "setText" | "handleBlur"
>;

/**
 * Renders no element, only its children. A function child gets the form
 * element props and the form, and runs once. `T` is the form that owns it.
 */
export type FormComponent<T> = (props: {
  readonly children: ((formProps: FormElementProps, form: T) => SolidElement) | SolidElement;
}) => SolidElement;

/** Props for `form.Field`. */
export interface FieldProps<V, E, N extends string> {
  /** A dotted name through objects, of a field that isn't an object. Read once. */
  readonly name: N;
  /** Renders the field. Runs once. */
  readonly children: (field: ExactFieldApi<ValueAt<V, N>, E>) => SolidElement;
}

/** `form.Field`: renders one field by name. */
export interface FieldComponent<in out V, in out E> {
  <N extends LeafPath<V>>(props: FieldProps<V, E, N>): SolidElement;
}

/**
 * A registered component bound to a form. It takes the component's own props
 * and the `name` of a field that fits it and isn't an object, then renders
 * the component with `field` filled in. `name` never reaches the component.
 */
export type BoundFieldComponent<V, E, C> = (props: OwnProps<C> & { readonly name: LeafPath<V> & FitPath<V, E, C> }) => SolidElement;

/** The registered components as bound on a form. A component whose field names plugins is `never` there. */
type BoundFieldComponents<V, E, F extends FieldComponents> = {
  readonly [K in keyof F]: [E] extends [FieldErrorOf<F[K]>]
    ? [FieldPluginsOf<F[K]>] extends [never]
      ? BoundFieldComponent<V, E, F[K]>
      : never
    : never;
};

/** The form's own members, besides the registered components. */
export interface FormMembers<V, E, I, R, F extends FieldComponents = NoFieldComponents> {
  /** The core store. */
  readonly store: FormStore<V, E, I, R>;
  /** The store id. */
  readonly id: string;
  /**
   * The form snapshot as reactive reads, such as `form.state.submitting`. It
   * subscribes the first time a getter is read inside a reactive owner, and
   * unsubscribes when the owner `createForm` ran in is disposed.
   */
  readonly state: FormState<I, R>;
  /** The props for the `<form>` element, the same object `Form` passes to its child first. */
  readonly formProps: FormElementProps;
  /** Submits. While a submit runs, a second call returns the running one. */
  readonly submit: FormStore<V, E, I, R>["submit"];
  /** Calls `event.preventDefault()`, then submits. Bound. */
  readonly handleSubmit: (event?: { preventDefault(): void }) => Promise<void>;
  readonly Form: FormComponent<SolidForm<V, E, I, R, F>>;
  readonly Field: FieldComponent<V, E>;
}

/** A form made in a component. Every member keeps its identity for the life of the form. */
export type SolidForm<V, E = FormError, I = undefined, R = unknown, F extends FieldComponents = NoFieldComponents> = FormMembers<
  V,
  E,
  I,
  R,
  F
> &
  BoundFieldComponents<V, E, F>;

/**
 * A form definition for Solid: what `createForm` takes. `O` is what the
 * function form of `define` takes, and `void` for a plain config. It keeps
 * full's parameter order, so an annotation keeps working after the move to
 * the full entry.
 */
export interface SolidFormDefinition<V, E = FormError, I = undefined, R = unknown, O = void, F extends FieldComponents = NoFieldComponents>
  extends FormDefinition<V, E, I, R, O> {
  /** Type information only: the form `createForm` makes from this definition. */
  readonly "~form"?: SolidForm<V, E, I, R, F>;
}

/** The form a definition makes: `FormOf<typeof search>`. */
export type FormOf<D> = D extends { readonly "~form"?: infer T } ? T : never;

/** Parts to pin at a name, as full's fieldsets give them. Mini keeps only `at`. */
export interface Fieldset<V> {
  /** The parts pinned at the dotted name `name`, for `define` to attach: `forms.define(config, Query.at("q"))`. */
  at<K extends string>(name: K): readonly Part<never, Nested<K, V>>[];
}

/** What `createForms` returns. */
export interface SolidForms<E = FormError, F extends FieldComponents = NoFieldComponents> {
  /**
   * Defines a form. Without a schema `defaultValues` sets the value type.
   * With one, any Standard Schema, `defaultValues` is required. The config
   * can be a function of per-form options, `define((options: O) => config)`,
   * and `createForm(definition, options)` then passes them. Parts after the
   * config attach where their `path` says, as `Query.at("q")` gives.
   */
  define<V = never, S extends StandardSchemaV1 = never, O = void, R = unknown>(
    config: DefineConfig<V, S, O, E, R>,
    ...parts: readonly Parts<NoInfer<DefinedValue<V, S>>>[]
  ): SolidFormDefinition<DefinedValue<V, S>, E, undefined, R, O, F>;
  /** Groups parts for a shape `V`, to pin at a field with `at`: `forms.fieldset<string>(trimmed)`. */
  fieldset<V>(...parts: readonly Parts<V>[]): Fieldset<V>;
}

/** Mini's entry point. Call it once at module scope. `F` is inferred from `fields`. */
export function createForms<F extends FieldComponents = NoFieldComponents>(options?: FormsOptions<F>): SolidForms<FormError, F> {
  // Core's `define` is an arrow function.
  // oxlint-disable-next-line typescript/unbound-method
  const { define } = createFormsCore(options);
  // The runtime is untyped inside. The type tests check the types.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return {
    // `createForm` reads the components from the definition, and takes options first when the config is a function.
    define: (...args: Parameters<typeof define>) => ({ ...define(...args), "~fields": options?.fields, "~options": typeof args[0] === "function" }),
    fieldset: (...parts: readonly Parts<unknown>[]) => ({
      at: (name: string) => parts.flat().map((part) => ({ ...part, path: part.path === undefined ? name : `${name}.${part.path}` })),
    }),
  } as never;
}

/** A handle as the store makes it, with the members the binding reads. */
interface Handle extends NamedAnyFieldHandle<unknown> {
  readonly "~subscribe": (listener: () => void) => () => void;
  readonly "~text": () => { display(value: unknown): string; afterInput?(input: TextControl, value: unknown, event: object): void } | undefined;
  readonly "~errorId": string;
}

type AnyStore = FormStore<unknown, unknown>;
type AnyForm = SolidForm<unknown, unknown>;

/**
 * Mirrors one store snapshot in one signal for the life of the current
 * owner, as full's `snapshotReader` does. With no owner it subscribes to
 * nothing. On the server it reads `serverRead`, and while hydrating it
 * starts from it and catches up once hydration settles.
 */
function snapshotReader<S>(read: () => S, serverRead: () => S, subscribe: (listener: () => void) => () => void): () => S {
  if (isServer) return serverRead;
  if (getOwner() === null) return read;
  const hydrating = isHydrating();
  const initial = hydrating ? serverRead() : read();
  // Snapshots are frozen objects, never functions, so the plain-value form of `createSignal` applies.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const [snapshot, setSnapshot] = createSignal<S>(initial as Exclude<S, Function>, { ownedWrite: true });
  const sync = () => {
    const next = read();
    setSnapshot(() => next);
  };
  onCleanup(subscribe(sync));
  if (hydrating && initial !== read()) queueMicrotask(sync);
  return snapshot;
}

// The store's and the handles' members are arrow functions, so they need no `this`.
// oxlint-disable typescript/unbound-method

/** Adds an enumerable getter to `target` for each key, reading that member of `read()`. */
function defineGetters(target: object, keys: readonly string[], read: () => object): void {
  for (const key of keys) Object.defineProperty(target, key, { enumerable: true, get: (): unknown => Reflect.get(read(), key) });
}

/** A field value as text, as full's: empty while it is null, undefined, `NaN` or not a primitive. */
const asText = (value: unknown): string =>
  typeof value === "string"
    ? value
    : (typeof value === "number" && !Number.isNaN(value)) || typeof value === "boolean" || typeof value === "bigint"
      ? String(value)
      : "";

const isControl = (from: unknown): from is TextControl => typeof from === "object" && from !== null && "setSelectionRange" in from && "value" in from;

/** The field object for a handle: getters over one signal, the commands, and the text pieces. */
function fieldApiOf(handle: Handle): object {
  // Mini's store holds no separate server snapshot of a field. The store a component makes starts where the server's did.
  const read = snapshotReader(handle.peek, handle.peek, handle["~subscribe"]);
  const field = {
    id: handle.id,
    errorId: handle["~errorId"],
    setValue: handle.setValue,
    handleBlur: handle.handleBlur,
    setErrors: handle.setErrors,
    get text() {
      const { value } = read();
      return handle["~text"]()?.display(value) ?? asText(value);
    },
    // Writes the text, then lets a display put its text in the element and place the caret.
    setText(text: string, from?: TextControl | { readonly target: EventTarget | null }) {
      // The display reads the element after the write, before Solid 1 would update it.
      batch(() => {
        handle.setValue(text);
        const afterInput = handle["~text"]()?.afterInput;
        const control = isControl(from) ? from : from?.target;
        if (afterInput && isControl(control)) afterInput(control, handle.peek().value, from === undefined || isControl(from) ? {} : from);
      });
    },
  };
  defineGetters(field, ["value", "name", "errors", "shownErrors", "invalid", "touched"], read);
  return field;
}

/**
 * The form snapshot as getters. The signal is made the first time a getter
 * is read inside an owner, and belongs to the owner `createForm` ran in.
 * Reads before that, outside any owner, or with no form owner read the
 * store directly.
 */
function formStateOf(store: AnyStore): FormState<undefined, unknown> {
  const owner = getOwner();
  const disposed = owner === null ? () => true : disposal(owner);
  let read: (() => FormSnapshot) | undefined;
  const current = () => {
    if (read) return read();
    if (owner === null || disposed() || getOwner() === null) return isServer ? store.getServerFormSnapshot() : store.getFormSnapshot();
    // Solid 1's `runWithOwner` gives undefined when the function throws.
    read = runWithOwner(owner, () => snapshotReader(store.getFormSnapshot, store.getServerFormSnapshot, store.subscribeForm));
    return read?.() ?? store.getFormSnapshot();
  };
  const state = {};
  defineGetters(state, Object.keys(store.getServerFormSnapshot()), current);
  // The getters give every member of the snapshot.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return state as FormState<undefined, unknown>;
}

/** Builds the form object around a new store. Call it in the owner the form's subscriptions belong to. */
function makeForm(store: AnyStore, fields: FieldComponents | undefined): AnyForm {
  const { handleSubmit } = store;
  const formProps: FormElementProps = {
    id: store.id,
    novalidate: true,
    onSubmit: (event) => {
      void handleSubmit(event);
    },
    ref: (element) => {
      // Solid 1 spreads `novalidate` to a property of that lowercase name, which does nothing.
      element.noValidate = true;
    },
  };
  // The store makes a handle for any path.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const fieldAt = (name: string) => fieldApiOf(store.fieldAt(store.pathOf(name) ?? []) as Handle);
  const registered: Record<string, unknown> = {};
  for (const [key, component] of Object.entries(fields ?? {})) {
    /** Renders the registered component with its `field` filled in. Props stay reactive, so none are destructured. */
    registered[key] = (props: { readonly name: string }) =>
      createComponent(component, merge(omit(props, "name"), { field: fieldAt(untrack(() => props.name)) }));
  }
  // The components run only after `form` below is made.
  const form: AnyForm = {
    ...registered,
    store,
    id: store.id,
    state: formStateOf(store),
    formProps,
    submit: store.submit,
    handleSubmit,
    Form: (props: Parameters<FormComponent<AnyForm>>[0]) =>
      untrack(() => {
        const children = props.children;
        return isRenderFunction(children) ? children(formProps, form) : children;
      }),
    // The generic component type is the public one. The runtime takes any name.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    Field: ((props: FieldProps<unknown, unknown, string>) => untrack(() => props.children(fieldAt(props.name) as never))) as never,
  };
  return form;
}
// oxlint-enable typescript/unbound-method

/**
 * Makes the form. Call it in a component body: the form's subscriptions end
 * with that owner. `options` is required when the definition was made with
 * the function form of `define`, and absent otherwise. The id defaults to
 * `createUniqueId()`, which matches between server and client.
 */
export function createForm<V, E, I, R, O, F extends FieldComponents>(
  definition: SolidFormDefinition<V, E, I, R, O, F>,
  ...args: CreateFormArgs<NoInfer<O>>
): SolidForm<V, E, I, R, F> {
  // `createForms` marks each definition with its components and whether its config is a function.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { "~fields": fields, "~options": takesOptions } = definition as { readonly "~fields"?: FieldComponents; readonly "~options"?: boolean };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const settings = args[takesOptions ? 1 : 0] as FormSettings | undefined;
  // The store's types follow the definition's. A plain config ignores the options.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const store = definition.createStore(args[0] as O, { id: settings?.id ?? createUniqueId() }) as unknown as AnyStore;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return makeForm(store, fields) as unknown as SolidForm<V, E, I, R, F>;
}

/**
 * Returns the props for an `<input>` on a string field:
 * `<input {...inputProps(field)} />`. `value` is `field.text`, and
 * `onInput` writes through `field.setText`. The value, `name` and aria
 * members are getters over the field's getters, so each updates on its own.
 * Errors show in `aria-invalid` and `aria-describedby` only while they are
 * in `shownErrors`. `describedBy` adds ids before the error id.
 */
export function inputProps(field: TextFieldLike, options?: TextInputOptions): TextInputProps {
  return {
    id: field.id,
    get name() {
      return field.name;
    },
    type: options?.type ?? "text",
    get value() {
      return field.text;
    },
    onInput: (event: Event) => {
      const input = event.currentTarget;
      if (input instanceof HTMLInputElement) field.setText(input.value, event);
    },
    onBlur: field.handleBlur,
    get "aria-invalid"() {
      return field.shownErrors.length > 0 ? "true" : undefined;
    },
    get "aria-describedby"() {
      const ids = [options?.describedBy, field.shownErrors.length > 0 ? field.errorId : undefined].filter(Boolean);
      return ids.length > 0 ? ids.join(" ") : undefined;
    },
  };
}
