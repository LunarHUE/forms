import type { StandardSchemaV1 } from "../standard-schema.js";

/** A default in a box, so that one of undefined differs from none. */
export type Found = { readonly value: unknown } | undefined;

/** How a schema library's defaults are read. */
export interface SchemaLibrary<S> {
  /** `schema` when this library made it. */
  readonly parse: (schema: unknown) => S | undefined;
  /** The default that the schema itself declares, if it is an input of the schema. */
  readonly declared: (schema: S) => Found;
  /** The schema that takes this one's input, for a pipe or a wrapper that changes nothing about it. */
  readonly inputOf: (schema: S) => S | undefined;
  /** The schemas of an object's keys. Undefined for any other schema. */
  readonly entriesOf: (schema: S) => Readonly<Record<string, S>> | undefined;
  /** The schemas that each take this one's whole input, so that together they have its keys. */
  readonly partsOf: (schema: S) => readonly S[] | undefined;
  /** The schema that takes what a transform makes of the input, for a pipe. */
  readonly nextOf: (schema: S) => S | undefined;
}

type Custom<S> = ((schema: S) => Found) | undefined;

/**
 * The runtime of a library's reader for `withSchema`. An object that declares
 * no default gets one made of its entries', if every entry has one. The schema
 * of the whole form gives the keys that have one, and the types ask for the rest.
 */
export function libraryReader<S>({ parse, declared, inputOf, entriesOf, partsOf, nextOf }: SchemaLibrary<S>) {
  const compose = (schema: S, whole: boolean, custom: Custom<S>): Found => {
    const input = inputOf(schema);
    if (input) return whole ? compose(input, whole, custom) : read(input, custom);
    const entries = entriesOf(schema);
    if (!entries) return undefined;
    const found = Object.entries(entries).map(([key, entry]) => [key, read(entry, custom)] as const);
    if (!whole && found.some(([, value]) => !value)) return undefined;
    return { value: Object.fromEntries(found.flatMap(([key, value]) => (value ? [[key, value.value]] : []))) };
  };
  const read = (schema: S, custom: Custom<S>): Found => declared(schema) ?? custom?.(schema) ?? compose(schema, false, custom);
  const keysOf = (schema: S, names: readonly string[]): readonly string[] | undefined => {
    const entries = entriesOf(schema);
    if (entries) return Object.keys(entries);
    const parts = partsOf(schema)?.map((part) => keysOf(part, names));
    if (parts?.every((keys) => !!keys)) return parts.flat();
    // A transform hides the keys of its input. Those after it only count when
    // they have every name, since any other could be renamed or added.
    const next = nextOf(schema);
    const keys = next && keysOf(next, names);
    return keys && names.every((name) => keys.includes(name)) ? keys : undefined;
  };
  return {
    defaultOf(given: StandardSchemaV1, whole?: boolean, custom?: Custom<S>): Found {
      const schema = parse(given);
      return schema && (whole ? compose(schema, true, custom) : read(schema, custom));
    },
    keysOf(given: StandardSchemaV1, names: readonly string[]): readonly string[] | undefined {
      const schema = parse(given);
      return schema && keysOf(schema, names);
    },
  };
}
