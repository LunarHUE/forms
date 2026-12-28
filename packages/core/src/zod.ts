import type { $ZodObject, $ZodPipe, $ZodReadonly, $ZodType, $ZodTypes } from "zod/v4/core";
import { libraryReader, type SchemaLibrary } from "./define/library-schema.js";
import type { KeyedRead, LibraryReader } from "./define/with-schema.js";

// These name only what a schema is made of. With Zod's own generic classes,
// TypeScript would also compare the inputs and outputs of recursive schemas and
// give up on their depth.

interface Made<D> {
  readonly _zod: { readonly def: D };
}

type Leaf =
  | "any"
  | "bigint"
  | "boolean"
  | "custom"
  | "date"
  | "enum"
  | "file"
  | "literal"
  | "nan"
  | "null"
  | "number"
  | "string"
  | "symbol"
  | "template_literal"
  | "undefined"
  | "unknown";

/** A schema without a transform in it, so that its output is also an input. */
export type PlainZod = Made<
  | { readonly type: Leaf }
  | { readonly type: "array"; readonly element: PlainZod }
  | { readonly type: "catch" | "default" | "nonoptional" | "nullable" | "optional" | "prefault" | "readonly"; readonly innerType: PlainZod }
  | { readonly type: "intersection"; readonly left: PlainZod; readonly right: PlainZod }
  | { readonly type: "map" | "record"; readonly keyType: PlainZod; readonly valueType: PlainZod }
  | { readonly type: "object"; readonly shape: { readonly [key: string]: PlainZod } }
  | { readonly type: "set"; readonly valueType: PlainZod }
  | { readonly type: "tuple"; readonly items: readonly PlainZod[]; readonly rest: PlainZod | null }
  | { readonly type: "union"; readonly options: readonly PlainZod[] }
>;

/** A schema that itself declares a default which its input can hold. */
export type DeclaredZodDefault = Made<
  | { readonly type: "default"; readonly innerType: PlainZod }
  | { readonly type: "prefault" }
  | { readonly type: "catch" | "nonoptional" | "nullable" | "optional" | "readonly"; readonly innerType: DeclaredZodDefault }
  | { readonly type: "pipe"; readonly in: DeclaredZodDefault }
>;

/** A schema that `zodReader` has a default for. `Custom` are those that `defaultOf` takes. */
export type ZodWithDefault<Custom = never> =
  | Custom
  | DeclaredZodDefault
  | Made<
      | { readonly type: "object"; readonly shape: { readonly [key: string]: ZodWithDefault<Custom> } }
      | { readonly type: "pipe"; readonly in: ZodWithDefault<Custom> }
      | { readonly type: "readonly"; readonly innerType: ZodWithDefault<Custom> }
    >;

type KeysWithDefault<S, Custom> =
  S extends $ZodObject<infer Shape>
    ? { [K in keyof Shape]: [Shape[K]] extends [ZodWithDefault<Custom>] ? K : never }[keyof Shape]
    : S extends $ZodPipe<infer In>
      ? KeysWithDefault<In, Custom>
      : S extends $ZodReadonly<infer Inner>
        ? KeysWithDefault<Inner, Custom>
        : never;

/** Tells `withSchema` which keys of a form's Zod schema have a default. Only a type. */
export interface ZodKeys<Custom = never> extends KeyedRead {
  readonly "~keys": KeysWithDefault<this["~schema"], Custom>;
}

/** The type of `zodReader`. `withSchema` puts the schemas of its own `defaultOf` in `~custom`. */
export interface ZodReader extends LibraryReader<$ZodType> {
  readonly "~known": ZodWithDefault<this["~custom"]> & $ZodType;
  readonly "~read": ZodKeys<this["~custom"]>;
}

type Def = $ZodTypes["_zod"]["def"];

// `def.type` tells the classes in `$ZodTypes` apart. Zod 3 has the same vendor but no `_zod`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion, no-underscore-dangle
const defOf = (schema: $ZodType): Def => (schema as $ZodTypes)._zod.def;

/** Whether `PlainZod` has the schema. One that is being checked further up counts as plain. */
function isPlain(schema: $ZodType, seen = new Set<$ZodType>()): boolean {
  if (seen.has(schema)) return true;
  seen.add(schema);
  const every = (...schemas: readonly ($ZodType | null | undefined)[]) => schemas.every((inner) => !inner || isPlain(inner, seen));
  const def = defOf(schema);
  switch (def.type) {
    case "any":
    case "bigint":
    case "boolean":
    case "custom":
    case "date":
    case "enum":
    case "file":
    case "literal":
    case "nan":
    case "null":
    case "number":
    case "string":
    case "symbol":
    case "template_literal":
    case "undefined":
    case "unknown":
      return true;
    case "array":
      return every(def.element);
    case "catch":
    case "default":
    case "nonoptional":
    case "nullable":
    case "optional":
    case "prefault":
    case "readonly":
      return every(def.innerType);
    case "intersection":
      return every(def.left, def.right);
    case "map":
    case "record":
      return every(def.keyType, def.valueType);
    case "object":
      return every(...Object.values<$ZodType>(def.shape));
    case "set":
      return every(def.valueType);
    case "tuple":
      return every(...def.items, def.rest);
    case "union":
      return every(...def.options);
    default:
      return false;
  }
}

const library: SchemaLibrary<$ZodType> = {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  parse: (schema) => (typeof schema === "object" && schema !== null && "_zod" in schema ? (schema as $ZodType) : undefined),
  declared(schema) {
    const def = defOf(schema);
    switch (def.type) {
      case "default":
        // Zod returns this default without parsing it, so it is an output.
        return isPlain(def.innerType) ? { value: def.defaultValue } : undefined;
      case "prefault":
        return { value: def.defaultValue };
      case "catch":
      case "nonoptional":
      case "nullable":
      case "optional":
      case "readonly":
        return library.declared(def.innerType);
      case "pipe":
        return library.declared(def.in);
      default:
        return undefined;
    }
  },
  inputOf(schema) {
    const def = defOf(schema);
    if (def.type === "pipe") return def.in;
    return def.type === "readonly" ? def.innerType : undefined;
  },
  entriesOf(schema) {
    const def = defOf(schema);
    return def.type === "object" ? def.shape : undefined;
  },
  partsOf(schema) {
    const def = defOf(schema);
    switch (def.type) {
      case "catch":
      case "default":
      case "nonoptional":
      case "nullable":
      case "optional":
      case "prefault":
      case "readonly":
        return [def.innerType];
      case "intersection":
        return [def.left, def.right];
      case "lazy":
        return [def.getter()];
      case "pipe":
        return [def.in];
      default:
        return undefined;
    }
  },
  nextOf(schema) {
    const def = defOf(schema);
    return def.type === "pipe" ? def.out : undefined;
  },
};

/**
 * The reader of Zod 4 schemas for `withSchema`, from `zod` or `zod/mini`. It
 * starts the form from the defaults that the schemas declare with `.default()`
 * or `.prefault()`, so only the others are left for `defaultValues` or a field.
 * It lists the keys of an object, an intersection or a lazy schema, so `merge`
 * can add fields to one. Pass `keysOf` for a schema that it can't list.
 *
 * ```ts
 * const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));
 * const invite = defineForm({
 *   fields: merge(z.object({ email: z.email(), role: z.enum(["admin", "user"]).default("user") })),
 *   defaultValues: { email: "" },
 * });
 * ```
 *
 * It makes up no values: a string without a default has none, and neither has
 * an optional or nullable schema. `.default()` on a schema with a transform is
 * an output that the form can't edit, so that has none either. Use
 * `.prefault()` there. Pass `defaultOf` for defaults of your own:
 *
 * ```ts
 * withSchema(zodReader, { defaultOf: (schema: z.ZodString) => (schema instanceof z.ZodString ? { value: "" } : undefined) });
 * ```
 */
// The members that are only types don't exist.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
export const zodReader = /* @__PURE__ */ libraryReader(library) as unknown as ZodReader;
