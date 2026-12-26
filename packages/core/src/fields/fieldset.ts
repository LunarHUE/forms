import { hasOwn, isPlainObject, own } from "../internal/equality.js";
import type { DefaultFactory } from "./default-factory.js";
import type { DefaultField, Field, FieldInput, FieldOutput } from "./field.js";

/**
 * Reusable fields by name, nested to any depth. It is a plain object, so forms
 * share one by naming it in their own tree, and `address.city` is still the
 * declared field with everything its steps added.
 *
 * ```ts
 * const address = { street: field("", validate(required)), city: field("") };
 * const customer = { name: field(""), billing: address, shipping: address };
 * ```
 */
export interface Fieldset {
  readonly [name: string]: Field<unknown> | Fieldset;
}

/** The values a fieldset's fields hold while they are edited. */
export type FieldsetInput<T> = {
  -readonly [K in keyof T]: T[K] extends Field<unknown> ? FieldInput<T[K]> : FieldsetInput<T[K]>;
};

/** One field's or group's output. Each member of a union has its own, so a loose `Fieldset` submits unknown values. */
type NodeOutput<T> = T extends Field<unknown> ? FieldOutput<T> : FieldsetOutput<T>;

/** The output with every field submitted. */
type FullOutput<T> = { -readonly [K in keyof T]: NodeOutput<T[K]> };

/** The names of the fields with a `submitWhen` step, including a union that keeps such a member. */
type ConditionalName<T> = {
  [K in keyof T]-?: [Extract<T[K], { readonly "~submitWhen": unknown }>] extends [never] ? never : K;
}[keyof T];

/** Makes the keys in `Name` optional and writes the result as one object type. */
type Omittable<T, Name extends keyof T> = Flat<Omit<T, Name> & Partial<Pick<T, Name>>>;
type Flat<T> = { [K in keyof T]: T[K] };

/**
 * The values a fieldset's fields submit. `unknown` for a field that leaves its
 * output to a schema. A field with a `submitWhen` step has an optional key.
 */
export type FieldsetOutput<T> = [ConditionalName<T>] extends [never] ? FullOutput<T> : Omittable<FullOutput<T>, ConditionalName<T>>;

/** The names in `T` that are, or contain, a field without its own default. Never for a complete fieldset. */
type MissingDefault<T> = {
  [K in keyof T]-?: T[K] extends DefaultField<unknown, unknown> | DefaultFactory<unknown>
    ? never
    : T[K] extends Field<unknown>
      ? K
      : [MissingDefault<T[K]>] extends [never]
        ? never
        : K;
}[keyof T];

type Supplied<T> = T extends Field<unknown> ? FieldInput<T> : FieldsetDefaults<T>;

/**
 * The defaults a fieldset takes from outside. A field without its own default
 * needs one here. For any other field it is optional and replaces the field's own.
 */
export type FieldsetDefaults<T> = { readonly [K in MissingDefault<T>]: Supplied<T[K]> } & {
  readonly [K in Exclude<keyof T, MissingDefault<T>>]?: Supplied<T[K]>;
};

/** What `fieldsetDefaults` takes after the fieldset. `defaults` can be left out when the fieldset is complete. */
export type DefaultsArgs<T> = [MissingDefault<T>] extends [never]
  ? [defaults?: FieldsetDefaults<T>]
  : [defaults: FieldsetDefaults<T>];

const isRecord = (value: unknown): value is object => typeof value === "object" && value !== null && isPlainObject(value);
const isField = (node: object): node is Field<unknown> => own(node, "~field") === true;

function resolve(fieldset: unknown, defaults: unknown, path: readonly string[]): object {
  const name = path.length > 0 ? `"${path.join(".")}"` : "The fieldset";
  if (!isRecord(fieldset)) throw new Error(`${name} must be a field or a plain object of fields.`);
  if (!isRecord(defaults)) throw new Error(`${name} needs a plain object of defaults.`);
  // `fromEntries` defines each key, so a field named `__proto__` can't change the prototype.
  return Object.fromEntries(
    Object.entries(fieldset).map(([key, node]) => {
      const at = [...path, key];
      const supplied = hasOwn(defaults, key);
      const value = own(defaults, key);
      if (!isRecord(node) || !isField(node)) return [key, resolve(node, supplied ? value : {}, at)];
      if (supplied) return [key, value];
      const createDefault = own(node, "createDefault");
      if (typeof createDefault === "function") return [key, createDefault()];
      if (hasOwn(node, "defaultValue")) return [key, own(node, "defaultValue")];
      throw new Error(`"${at.join(".")}" has no default. Declare one on the field or pass it in.`);
    }),
  );
}

/**
 * Makes the starting values of one form instance. Every call builds new
 * objects for the fieldset and the ones nested in it, so call it once per
 * instance, in the `defineForm` callback. A field's own value isn't cloned, so
 * an array or object default is the same reference in every instance. The
 * `defaultFactory` step makes a new one per call instead.
 *
 * `defaults` is required when a field has no default of its own. An own key
 * counts even if it holds undefined. Names the fieldset doesn't have are left out.
 *
 * ```ts
 * const contact = { email: field("", validate(required)), role: field(validate(knownRole)) };
 *
 * const form = defineForm(({ role }: { role: string }) => ({
 *   defaultValues: fieldsetDefaults(contact, { role }),
 * }));
 * ```
 */
export function fieldsetDefaults<T extends Fieldset>(fieldset: T, ...[defaults]: DefaultsArgs<T>): FieldsetInput<T> {
  // `resolve` follows the declared tree, and `DefaultsArgs` asked for every default it lacks.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return resolve(fieldset, defaults === undefined ? {} : defaults, []) as FieldsetInput<T>;
}
