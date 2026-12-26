import type { Field, FieldError } from "../fields/field.js";
import type { FieldRecord } from "./check.js";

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

/** `unknown` for every field whose dependencies are all in `Known`, so that it changes nothing in an intersection. */
type CheckDependencies<S, Known> = {
  readonly [K in keyof S]: [Exclude<DependencyName<S[K]>, Known>] extends [never]
    ? unknown
    : FieldError<`There is no field "${Exclude<DependencyName<S[K]>, Known>}" to depend on.`>;
};

/** Turns the fields an edit changed into the fields to check, in the order they are declared. */
export type EditSelector<Changed extends string, Selected extends string> = (
  changed: readonly Changed[],
) => readonly Selected[];

/**
 * Makes the step that names the top-level fields this one's checks read. The
 * names add to those of earlier steps. The step doesn't know the form, so
 * `createEditSelector` is what checks that they exist.
 *
 * It only declares them. Nothing runs until a caller passes the fields to
 * `createEditSelector`, and checks still get their own field's value alone.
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
 * Reads the dependencies of `fields` once and returns the function that picks
 * what to check after an edit: the changed fields and the ones that depend on
 * them directly, once each. Its result fits the `keys` of `validateFields`.
 * An explicit scope, such as a wizard step, goes to `keys` as it is.
 *
 * Every dependency has to name one of `fields`. When the form has more fields
 * than were declared, pass its values to allow those names too. Only the type
 * of the values is used.
 *
 * The caller keeps the function, one for as many forms as share `fields`.
 */
export function createEditSelector<S extends FieldRecord, V extends object = S>(
  fields: S & CheckDependencies<S, keyof V>,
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
