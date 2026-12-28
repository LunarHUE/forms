import type { $ZodType, $ZodTypes } from "zod/v4/core";

/** What a project writes for `merge` to tell the fields that its Zod schema lacks. */
export function keysOf(schema: unknown): readonly string[] | undefined {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, no-underscore-dangle
  const { def } = (schema as $ZodTypes)._zod;
  return def.type === "pipe" ? keysOf(def.in) : def.type === "object" ? Object.keys(def.shape) : undefined;
}

/** What a project writes for `withSchema` to read defaults from its Zod schemas. Core has none. */
export function defaultOf(schema: $ZodType): { readonly value: unknown } | undefined {
  // Every Zod schema is one of these classes, and `def.type` tells them apart.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, no-underscore-dangle
  const { def } = (schema as $ZodTypes)._zod;
  switch (def.type) {
    case "string":
      return { value: "" };
    case "boolean":
      return { value: false };
    case "array":
      return { value: [] };
    case "literal":
      return { value: def.values[0] };
    case "default":
    case "prefault":
      return { value: def.defaultValue };
    case "optional":
      return { value: undefined };
    case "nullable":
      return { value: null };
    case "pipe":
      return defaultOf(def.in);
    case "object":
      return { value: Object.fromEntries(Object.entries(def.shape).map(([key, entry]) => [key, defaultOf(entry)?.value])) };
    case "union":
      return "discriminator" in def && def.options[0] ? defaultOf(def.options[0]) : undefined;
    default:
      return undefined;
  }
}
