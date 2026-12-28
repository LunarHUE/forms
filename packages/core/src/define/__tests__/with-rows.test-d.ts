import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { EachKey, KeyedRows } from "../../fields/keyed-rows.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement } from "../../submission/engine.js";
import { define } from "../define.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withValidation } from "../with-validation.js";

declare const date: StandardSchemaV1<string, Date>;
declare const notEmpty: (rows: readonly unknown[]) => { message: string } | undefined;

const line = { id: field(0), due: schemaField(date, ""), parts: each({ size: field(0) }) };
const lines = field(each(line, { keyOf: ({ id }) => id }), validate(notEmpty));
const fields = { name: field(""), tags: field<string[]>([]), group: fieldset({ inner: each(line) }), lines };
const definition = pipe(define, withFields, withRows, withValidation)(({ name }: { name: string }) => ({
  fields,
  defaultValues: { name },
  onSubmit: (values) => values.lines.map(({ due }) => due),
}));

interface Line {
  id: number;
  due: string;
  parts: { size: number }[];
}

describe("withRows", () => {
  it("types the rows with the fields' input", () => {
    const { form, dispose } = mountDefinition(definition, { name: "" });
    const rows = form.rows("lines");
    expectTypeOf(rows).toExtend<KeyedRows<Line>>();
    expectTypeOf(rows.get().items).toEqualTypeOf<readonly Line[]>();
    rows.insert(0, { id: 1, due: "", parts: [] });
    // @ts-expect-error A row is edited as a string.
    rows.insert(0, { id: 1, due: new Date(), parts: [] });
    // @ts-expect-error The row lacks its parts.
    rows.insert(0, { id: 1, due: "" });
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, Date[]>>>();
    expectTypeOf(form).not.toHaveProperty("update");
    expectTypeOf(dispose).toEqualTypeOf<(this: void) => void>();
  });

  it("takes only top-level each fields", () => {
    expectTypeOf<EachKey<typeof fields>>().toEqualTypeOf<"lines">();
    const { form } = mountDefinition(definition, { name: "" });
    // @ts-expect-error An array that isn't an each field has no rows.
    form.rows("tags");
    // @ts-expect-error Nor does one inside a group.
    form.rows("group");
    // @ts-expect-error There is no such field.
    form.rows("line");
  });
});
