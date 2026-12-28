import type { FormError } from "../errors.js";
import { isPlainObject, own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { ValidatorResult } from "../validator.js";
import type { DependentField } from "../validation/dependencies.js";
import type { AsyncField } from "../validation/validate-async.js";
import type { Widened } from "../value.js";
import type { TextHandle } from "./mask.js";
import type { DefaultSchemaField } from "./schema.js";

/** Checks a field's value. The type leaves out promises, so a check can't be async. */
export type FieldCheck<V> = (value: V) => ValidatorResult<FormError>;

/**
 * A reusable field declaration. It holds no value, and a step returns a new
 * one instead of changing it, so any number of forms can share it.
 */
export interface Field<Input, Output = unknown> {
  /** Tells a declaration from a default value. */
  readonly "~field": true;
  /** Only a type. `output` is unknown until a default or a schema decides it. */
  readonly "~types"?: { readonly input: Input; readonly output: Output };
  /**
   * What `validate` added, in order. Each one takes `Input` or something wider.
   * The parameter is `never` so that a field of a narrower type still fits a
   * step written for a wider one.
   */
  readonly checks: readonly FieldCheck<never>[];
  /** What `submitWhen` added, in order. */
  readonly "~submitWhen"?: readonly FieldCondition[];
  /** What `validateWhen` added, in order. */
  readonly "~validateWhen"?: readonly FieldCondition[];
  /** What `mask` added. It gives the field's handle the members of the mask. */
  readonly "~mask"?: (this: void, handle: TextHandle) => void;
}

/** Decides from a field's value and the fields beside it. The parameters are `never` as in `checks`. */
export type FieldCondition = (value: never, values: never) => boolean;

/**
 * A field that declares its own default. A field without one has no
 * `defaultValue` key, so a default of undefined still counts as a default.
 */
export interface DefaultField<Input, Output> extends Field<Input, Output> {
  /** Every use of the field shares this reference. For fresh objects, supply defaultValues in a definition callback. */
  readonly defaultValue: Input;
}

/** What a step that adds a check leaves in a field's type, since only a form with a validation step runs checks. */
export interface CheckedField {
  /** Only a type. No field has it at runtime. */
  readonly "~checked"?: true;
}

/**
 * What `field` leaves in the type of a field without a schema or a step that only validation reads.
 *
 * TypeScript drops a member of a ternary or an array when it is a subtype of another one, and a field with a check
 * would be one of the same field without it. An optional key that only the plain field names prevents that, and
 * either still fits a `Field` or `DefaultField`.
 */
export interface UncheckedField {
  /** Only a type. No field has it at runtime. */
  readonly "~unchecked"?: true;
}

/** The keys that the steps which only validation reads leave in a field's type. The condition steps also add `~dependsOn`. */
type ValidationKey = keyof CheckedField | keyof AsyncField | keyof DependentField<string>;

/** Never for a field that works without validation. For a union, whatever one of its members needs. */
export type NeedsValidation<N> = N extends { readonly schema: StandardSchemaV1 } ? "schema" : N extends unknown ? Extract<keyof N, ValidationKey> : never;

/** `F` with the mark of `UncheckedField` when it needs no validation. */
type Marked<F> = F extends unknown ? ([NeedsValidation<F>] extends [never] ? F & UncheckedField : F) : never;

/** `F` without that mark, which a step that adds a check would keep. */
type Unmarked<F> = F extends infer Rest & UncheckedField ? Rest : F;

/** The value a field holds while it is edited. */
export type FieldInput<F extends Field<unknown>> = NonNullable<F["~types"]>["input"];

/** The value a field submits. */
export type FieldOutput<F extends Field<unknown>> = NonNullable<F["~types"]>["output"];

/** The type a value can't have, so the compiler prints `Message` where a first argument doesn't fit. */
export interface FieldError<Message extends string> {
  readonly fieldError: Message;
}

/** The field the steps start from. The tuples keep a union from being split into one field per member. */
type Start<First> = unknown extends First
  ? DefaultField<First, First>
  : [First] extends [Field<unknown>]
    ? First
    : [First] extends [(field: never) => infer Result extends Field<unknown>]
      ? Result
      : DefaultField<Widened<First>, Widened<First>>;

/** `unknown` unless `First` is a schema, or can be a function that isn't a step. */
type CheckFirst<First> = unknown extends First
  ? unknown
  : [First] extends [never]
    ? unknown
    : [First] extends [StandardSchemaV1]
      ? FieldError<"A schema can't be a field's default. Use field(default, schema), or schemaField(schema) for a field without a default.">
      : [Extract<First, (...args: never) => unknown>] extends [never]
        ? unknown
        : [First] extends [(field: Field<never>) => Field<unknown>]
          ? unknown
          : FieldError<"A function must accept a field without a default or metadata.">;

type Step<A, B> = (field: A) => B;

export const isField = (value: unknown): value is Field<unknown> => isPlainObject(value) && own(value, "~field") === true;

/**
 * Declares a field from its default value, from another field, or from a step
 * alone. The steps then run once each, left to right. Without a default, the
 * schema the field extends has to supply it.
 *
 * A step is any function that takes a field and returns one, so a project can
 * write its own. Return a copy, and keep the field's type in `F`.
 *
 * ```ts
 * const limit = (max: number) => <F extends Field<string>>(field: F) => ({ ...field, maxLength: max });
 *
 * const email = field("");
 * const workEmail = field(email, limit(40));
 * const extension = field(limit(4));
 * ```
 *
 * A Standard Schema right after the default makes a field that it validates,
 * as `schemaField(schema, defaultValue)` does. The default is the schema's input.
 *
 * ```ts
 * const role = field("user", roleSchema, validate(knownRole));
 * ```
 */
export function field<T>(first: T & CheckFirst<T>): Marked<Start<T>>;
export function field<T, A extends Field<unknown>>(first: T & CheckFirst<T>, s1: Step<Unmarked<Start<T>>, A>): Marked<A>;
export function field<T, A extends Field<unknown>, B extends Field<unknown>>(
  first: T & CheckFirst<T>,
  s1: Step<Unmarked<Start<T>>, A>,
  s2: Step<A, B>,
): Marked<B>;
export function field<T, A extends Field<unknown>, B extends Field<unknown>, C extends Field<unknown>>(
  first: T & CheckFirst<T>,
  s1: Step<Unmarked<Start<T>>, A>,
  s2: Step<A, B>,
  s3: Step<B, C>,
): Marked<C>;
export function field<
  T,
  A extends Field<unknown>,
  B extends Field<unknown>,
  C extends Field<unknown>,
  D extends Field<unknown>,
>(first: T & CheckFirst<T>, s1: Step<Unmarked<Start<T>>, A>, s2: Step<A, B>, s3: Step<B, C>, s4: Step<C, D>): Marked<D>;
// After the others. A schema never matches one of those, but trying these first would fix the types of a generic step.
export function field<S extends StandardSchemaV1>(first: NoInfer<StandardSchemaV1.InferInput<S>>, schema: S): DefaultSchemaField<S>;
export function field<S extends StandardSchemaV1, A extends Field<unknown>>(
  first: NoInfer<StandardSchemaV1.InferInput<S>>,
  schema: S,
  s1: Step<DefaultSchemaField<S>, A>,
): A;
export function field<S extends StandardSchemaV1, A extends Field<unknown>, B extends Field<unknown>>(
  first: NoInfer<StandardSchemaV1.InferInput<S>>,
  schema: S,
  s1: Step<DefaultSchemaField<S>, A>,
  s2: Step<A, B>,
): B;
export function field<S extends StandardSchemaV1, A extends Field<unknown>, B extends Field<unknown>, C extends Field<unknown>>(
  first: NoInfer<StandardSchemaV1.InferInput<S>>,
  schema: S,
  s1: Step<DefaultSchemaField<S>, A>,
  s2: Step<A, B>,
  s3: Step<B, C>,
): C;
export function field(first: unknown, ...steps: Step<never, unknown>[]): unknown {
  const start: Field<unknown> & { defaultValue?: unknown } = { "~field": true, checks: [] };
  let current: Field<unknown> = start;
  if (isField(first)) current = first;
  // The overloads take a function only when it is a step.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  else if (typeof first === "function") steps.unshift(first as Step<never, unknown>);
  else start.defaultValue = first;
  for (const step of steps) {
    // The overloads checked that each step takes what the one before it returned.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const next = "~standard" in step ? { ...current, schema: step } : step(current as never);
    if (!isField(next)) throw misuse("A field step must return a field.");
    current = next;
  }
  return current;
}

/**
 * Makes the step that adds a check after the field's earlier ones. Annotate the
 * parameter of an inline check, since TypeScript can't infer it from the field.
 */
// Generic in `F` so that the step keeps the default and what custom steps added.
export function validate<V>(check: FieldCheck<V>): <F extends Field<V>>(field: F) => F & CheckedField {
  return (target) => ({ ...target, checks: [...target.checks, check] });
}
