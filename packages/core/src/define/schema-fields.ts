import { isField } from "../fields/field.js";
import type { Fieldset } from "../fields/fieldset.js";
import { nest, nestingOf } from "../fields/nesting.js";
import { isSchema, schemaField } from "../fields/schema.js";
import { hasOwn, isPlainObject, own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { LooseDefaultOf } from "./schema-step.js";
import type { SchemaFieldset } from "./with-schema.js";

export const hasDefault = (field: object) => hasOwn(field, "createDefault") || hasOwn(field, "defaultValue");

/** Makes a field of every schema in `node`, and gives those without a default the one `defaultOf` reads. */
export function toFields(node: SchemaFieldset, defaultOf: LooseDefaultOf, path: readonly string[] = []): Fieldset {
  const fields: Fieldset = Object.fromEntries(
    Object.entries(node).map(([key, child]) => {
      const at = [...path, key];
      if (!isField(child) && !isSchema(child)) {
        // `fieldsetDefaults` refuses what isn't an object either.
        return [key, isPlainObject(child) ? toFields(child, defaultOf, at) : child];
      }
      const field = isField(child) ? child : schemaField(child);
      const schema = own(field, "schema");
      if (!defaultOf || !isSchema(schema) || hasDefault(field)) return [key, field];
      const createDefault = () => {
        const found = defaultOf(schema);
        if (!found) throw misuse(`"${at.join(".")}" has no default. Declare one on the field or pass it in.`);
        return found.value;
      };
      return [key, { ...field, createDefault }];
    }),
  );
  // Converting schema leaves rebuilds the map. Carry over its group marker.
  return nest(fields, nestingOf(node));
}
