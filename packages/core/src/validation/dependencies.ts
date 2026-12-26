import type { FormError } from "../errors.js";
import { validate, type Field, type FieldError } from "../fields/field.js";
import type { ValidatorResult } from "../validator.js";
import type { DeepReadonly } from "../value.js";
import type { FieldInputs, FieldReads, FieldRecord, ReadingField } from "./check.js";

/** A field that has to be checked again after an edit to one of the fields in `Name`. */
export interface DependentField<Name extends string> {
  /**
   * The names are keys, not a list, so that the types of two `dependsOn` steps
   * add up when they intersect. Two list types would leave no name at all.
   */
  readonly "~dependsOn": Readonly<Record<Name, true>>;
}

/** The names `F` depends on. Never for a field that declares none, or whose type was widened to `Field`. */
export type DependencyName<F> = F extends { readonly "~dependsOn": infer Names } ? keyof Names & string : never;

/**
 * The keys of `Reads` that `Values` lacks or has with a type the check can't
 * take. A snapshot is deeply readonly, so both sides are compared that way.
 */
type Unreadable<Reads, Values> = {
  [K in keyof Reads & string]: DeepReadonly<Values> extends DeepReadonly<Pick<Reads, K>> ? never : K;
}[keyof Reads & string];

/**
 * `unknown` for every field whose dependencies are all in `Values`, with the
 * types its checks read, so that it changes nothing in an intersection.
 */
type CheckDependencies<S, Values> = {
  readonly [K in keyof S]: [Exclude<DependencyName<S[K]>, keyof Values>] extends [never]
    ? [Unreadable<FieldReads<S[K]>, Values>] extends [never]
      ? unknown
      : FieldError<`The field "${Unreadable<FieldReads<S[K]>, Values>}" doesn't have the type this field's check reads.`>
    : FieldError<`There is no field "${Exclude<DependencyName<S[K]>, keyof Values>}" to depend on.`>;
};

/** Every key of every member, where `keyof` alone gives only the ones a union's members share. */
type AnyKey<T> = T extends unknown ? keyof T : never;

/** `unknown` when `Name` has every key of `Values`. */
export type CheckNames<Values, Name> = [Exclude<AnyKey<Values>, Name>] extends [never]
  ? unknown
  : FieldError<`The check reads "${Exclude<AnyKey<Values>, Name> & (string | number)}", so name it too.`>;

/** Turns the fields an edit changed into the fields to check, in the order they are declared. */
export type EditSelector<Changed extends string, Selected extends string> = (
  changed: readonly Changed[],
) => readonly Selected[];

/**
 * Makes the step that names the top-level fields this one's checks read. The
 * names add to those of earlier steps. The step doesn't know the form, so what
 * takes the fields checks that the names exist: `createEditSelector`, or
 * `withOutput` and `validateFieldset`, where a field in a group or a row can
 * only name the ones beside it. Those two let a name typed as `string` pass.
 *
 * It only declares them. Nothing runs until a caller passes the fields to
 * `createEditSelector`, and `validate` still passes a check its own field's
 * value alone. `validateWith` adds a check that gets the others too.
 *
 * ```ts
 * const visit = { start: field(""), end: field("", dependsOn("start")) };
 * ```
 */
export function dependsOn<Name extends string>(
  ...names: readonly [Name, ...Name[]]
): <F extends Field<unknown>>(field: F) => F & DependentField<Name> {
  // `fromEntries` and the spread also copy a name such as `__proto__` as an own key.
  const added = Object.fromEntries(names.map((name) => [name, true]));
  return <F extends Field<unknown>>(target: F) => {
    const { "~dependsOn": earlier }: Field<unknown> & Partial<DependentField<string>> = target;
    // `fromEntries` forgets which names it was given.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return { ...target, "~dependsOn": { ...earlier, ...added } } as F & DependentField<Name>;
  };
}

/**
 * Makes the step that adds a check which reads other top-level fields. It
 * names them as `dependsOn` does, so an edit to one checks this field again.
 * Annotate both parameters. The names have to match the keys of the second.
 *
 * `createEditSelector` and `validateFields` check that the form has fields of
 * those names and types. The values are the ones `validateFields` read for the
 * whole run, so every check sees the same form. They aren't copied or reduced
 * to `names`, so only the types keep a check from reading an unnamed field.
 *
 * ```ts
 * const visit = {
 *   start: field(0),
 *   end: field(0, validateWith(["start"], (end: number, { start }: { start: number }) =>
 *     end < start ? { message: "Ends before it starts" } : undefined)),
 * };
 * ```
 */
export function validateWith<V, Values extends object, Name extends keyof Values & string>(
  names: readonly [Name, ...Name[]] & CheckNames<Values, Name>,
  check: (value: V, values: Values) => ValidatorResult<FormError>,
): <F extends Field<V>>(field: F) => F & DependentField<Name> & ReadingField<Values> {
  // A function of its own, so the mark doesn't end up on the caller's.
  // `checkField` passes a marked check the values, which a `FieldCheck` can't say.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const reading = (value: V, values?: unknown) => check(value, values as Values);
  const add = validate(Object.assign(reading, { "~reads": true }));
  // Without `CheckNames`, which hides the tuple from the spread.
  const list: readonly [Name, ...Name[]] = names;
  const depend = dependsOn(...list);
  return (target) => add(depend(target));
}

/**
 * Reads the dependencies of `fields` once and returns the function that picks
 * what to check after an edit: the changed fields and the ones that depend on
 * them directly, once each. Its result fits the `keys` of `validateFields`.
 * An explicit scope, such as a wizard step, goes to `keys` as it is.
 *
 * Every dependency has to name one of `fields`, with the type its check reads.
 * When the form has more fields than were declared, pass its values to allow
 * those names too. Only the type of the values is used.
 *
 * The caller keeps the function, one for as many forms as share `fields`.
 */
export function createEditSelector<S extends FieldRecord, V extends object = FieldInputs<S>>(
  fields: S & CheckDependencies<S, V>,
  _values?: V,
): EditSelector<keyof V & string, keyof S & string> {
  interface Entry {
    readonly key: keyof S & string;
    readonly order: number;
  }
  // By changed field, the entries to check. A map, so `constructor` is a name like any other.
  const affected = new Map<string, Entry[]>();
  // `Object.entries` forgets the keys of `S` and what the steps added.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const declared = Object.entries(fields) as [keyof S & string, Partial<DependentField<string>>][];
  for (const [order, [key, { "~dependsOn": names = {} }]] of declared.entries()) {
    const entry: Entry = { key, order };
    for (const name of new Set([key, ...Object.keys(names)])) {
      const entries = affected.get(name);
      if (entries) entries.push(entry);
      else affected.set(name, [entry]);
    }
  }
  return (changed) => {
    const selected = new Set(changed.flatMap((key) => affected.get(key) ?? []));
    // `toSorted` isn't in ES2020, and this sorts a copy.
    // oxlint-disable-next-line unicorn/no-array-sort
    return [...selected].sort((a, b) => a.order - b.order).map(({ key }) => key);
  };
}
