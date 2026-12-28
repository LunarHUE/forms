import type { GenericSchema, GenericSchemaAsync } from "valibot";
import { libraryReader, type SchemaLibrary } from "./define/library-schema.js";
import type { KeyedRead, LibraryReader } from "./define/with-schema.js";

/** A Valibot schema, sync or async. */
export type ValibotSchema = GenericSchema | GenericSchemaAsync;

type Wrapper = "exact_optional" | "nullable" | "nullish" | "optional" | "undefinedable";
type ObjectType = "loose_object" | "object" | "object_with_rest" | "strict_object";

/** A schema that declares a default. An async one can also have a function that returns a promise, so no function counts there. */
export type DeclaredValibotDefault = ValibotSchema & { readonly type: Wrapper } & (
    | { readonly async: false; readonly default: {} | null }
    | { readonly async: true; readonly default: string | number | bigint | boolean | symbol | null | readonly unknown[] | Date }
  );

/** A schema that `valibotReader` has a default for. `Custom` are those that `defaultOf` takes. */
export type ValibotWithDefault<Custom = never> =
  | Custom
  | DeclaredValibotDefault
  | (ValibotSchema & { readonly type: ObjectType; readonly entries: { readonly [key: string]: ValibotWithDefault<Custom> } });

type KeysWithDefault<S, Custom> = S extends { readonly type: ObjectType; readonly entries: infer Entries }
  ? { [K in keyof Entries]: [Entries[K]] extends [ValibotWithDefault<Custom>] ? K : never }[keyof Entries]
  : never;

/** Tells `withSchema` which keys of a form's Valibot schema have a default. Only a type. */
export interface ValibotKeys<Custom = never> extends KeyedRead {
  readonly "~keys": KeysWithDefault<this["~schema"], Custom>;
}

/** The type of `valibotReader`. `withSchema` puts the schemas of its own `defaultOf` in `~custom`. */
export interface ValibotReader extends LibraryReader<ValibotSchema> {
  readonly "~known": ValibotWithDefault<this["~custom"]>;
  readonly "~read": ValibotKeys<this["~custom"]>;
}

/** The members of a schema that this reads. Those besides `type` are only on some. */
interface Node {
  readonly type: string;
  readonly default?: unknown;
  readonly entries?: Readonly<Record<string, ValibotSchema>>;
  readonly options?: readonly ValibotSchema[];
  readonly pipe?: readonly unknown[];
  readonly wrapped?: ValibotSchema;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const nodeOf = (schema: ValibotSchema) => schema as unknown as Node;

const wrappers: readonly string[] = ["exact_optional", "nullable", "nullish", "optional", "undefinedable"] satisfies Wrapper[];
const objects: readonly string[] = ["loose_object", "object", "object_with_rest", "strict_object"] satisfies ObjectType[];

const isPromise = (value: unknown) => typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";

// A pipe has the members of its first schema, so it reads as what it takes.
const library: SchemaLibrary<ValibotSchema> = {
  parse: (schema) =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    typeof schema === "object" && schema !== null && "kind" in schema && schema.kind === "schema" ? (schema as ValibotSchema) : undefined,
  declared(schema) {
    const { type, default: given } = nodeOf(schema);
    if (!wrappers.includes(type) || given === undefined) return undefined;
    // As Valibot's `getDefault` does, without loading Valibot for it.
    const value: unknown = typeof given === "function" ? given() : given;
    return isPromise(value) ? undefined : { value };
  },
  inputOf: () => undefined,
  entriesOf(schema) {
    const { type, entries } = nodeOf(schema);
    return objects.includes(type) ? entries : undefined;
  },
  partsOf(schema) {
    const { type, options, wrapped } = nodeOf(schema);
    return type === "intersect" ? options : wrapped && [wrapped];
  },
  nextOf: (schema) => nodeOf(schema).pipe?.slice(1).flatMap((item) => library.parse(item) ?? [])[0],
};

/**
 * The reader of Valibot schemas for `withSchema`. It starts the form from the
 * defaults that the schemas declare, as the second argument of `optional`,
 * `nullable` and the like, so only the others are left for `defaultValues` or
 * a field. It lists the keys of an object or an intersection, so `merge` can add
 * fields to one. Pass `keysOf` for a schema that it can't list.
 *
 * ```ts
 * const defineForm = pipe(define, withFields, withValidation, withSchema(valibotReader));
 * const invite = defineForm({
 *   fields: merge(v.object({ email: v.pipe(v.string(), v.email()), role: v.optional(v.picklist(["admin", "user"]), "user") })),
 *   defaultValues: { email: "" },
 * });
 * ```
 *
 * It makes up no values: a string without a default has none, and neither has
 * `optional` or `nullable` without a second argument. Pass `defaultOf` for
 * defaults of your own:
 *
 * ```ts
 * withSchema(valibotReader, { defaultOf: (schema: v.StringSchema<undefined>) => (schema.type === "string" ? { value: "" } : undefined) });
 * ```
 */
// The members that are only types don't exist.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const valibotReader = /* @__PURE__ */ libraryReader(library) as unknown as ValibotReader;
