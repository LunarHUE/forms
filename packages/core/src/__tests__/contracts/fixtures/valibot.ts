import { getDefault, type GenericSchema, type GenericSchemaAsync } from "valibot";

type ValibotSchema = GenericSchema | GenericSchemaAsync;

/** The members of a Valibot schema that this reads. Each is only on the types that have it. */
interface Node {
  readonly type: string;
  readonly entries: Readonly<Record<string, ValibotSchema>>;
  readonly options: readonly ValibotSchema[];
  readonly literal: unknown;
}

/** What a project writes for `merge` to tell the fields that its Valibot schema lacks. */
export function keysOf(schema: unknown): readonly string[] | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { entries } = schema as Partial<Node>;
  return entries && Object.keys(entries);
}

/** What a project writes for `withSchema` to read defaults from its Valibot schemas. Core has none. */
export function defaultOf(schema: ValibotSchema): { readonly value: unknown } | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { type, entries, options, literal } = schema as unknown as Node;
  switch (type) {
    case "string":
      return { value: "" };
    case "boolean":
      return { value: false };
    case "array":
      return { value: [] };
    case "literal":
      return { value: literal };
    case "optional":
      return { value: getDefault(schema) };
    case "nullable":
    case "nullish":
      return { value: getDefault(schema) ?? (type === "nullable" ? null : undefined) };
    case "object":
      return { value: Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, defaultOf(entry)?.value])) };
    case "variant":
      return options[0] && defaultOf(options[0]);
    default:
      return undefined;
  }
}
