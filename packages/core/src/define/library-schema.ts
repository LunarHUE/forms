import { isPlainObject, own } from "../internal/equality.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { withSchema } from "./with-schema.js";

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
}

/**
 * `withSchema` with a reader for one library. An object that declares no
 * default gets one made of its entries', if every entry has one. The schema of
 * the whole form gives the keys that have one, and the types ask for the rest.
 */
export function withLibrary<S>({ parse, declared, inputOf, entriesOf }: SchemaLibrary<S>, defaultOf: ((schema: S) => Found) | undefined): object {
  const compose = (schema: S, whole: boolean): Found => {
    const input = inputOf(schema);
    if (input) return whole ? compose(input, whole) : read(input);
    const entries = entriesOf(schema);
    if (!entries) return undefined;
    const found = Object.entries(entries).map(([key, entry]) => [key, read(entry)] as const);
    if (!whole && found.some(([, value]) => !value)) return undefined;
    return { value: Object.fromEntries(found.flatMap(([key, value]) => (value ? [[key, value.value]] : []))) };
  };
  const read = (schema: S): Found => declared(schema) ?? defaultOf?.(schema) ?? compose(schema, false);

  return (define: never) => {
    // `withSchema` reads the form's schema right after it gets the config, and before any field's.
    let root: unknown;
    const step = withSchema({
      defaultOf(given: StandardSchemaV1): Found {
        const whole = given === root;
        root = undefined;
        const schema = parse(given);
        return schema && (whole ? compose(schema, true) : read(schema));
      },
    });
    // The types of `SchemaStep` checked both already.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const inner = step(define) as unknown as (config: (props: unknown) => unknown) => unknown;
    return (config: unknown) =>
      inner((props) => {
        const resolved: unknown = typeof config === "function" ? config(props) : config;
        root = isPlainObject(resolved) ? own(resolved, "schema") : undefined;
        return resolved;
      });
  };
}
