import { describe, expectTypeOf, it } from "vitest";
import type { ArrayRows } from "../../fields/array-rows.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { Row } from "../../fields/rows.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { Settlement, SubmissionEngine } from "../../submission/engine.js";
import { createAsyncChecks } from "../../validation/async.js";
import { defineForm } from "../definition.js";
import { fieldRows, type EachKey, type FieldRowsOptions } from "../field-rows.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { mountFields, withOutput } from "../with-output.js";

declare const engine: SubmissionEngine;
declare const date: StandardSchemaV1<string, Date>;
declare const notEmpty: (rows: readonly unknown[]) => { message: string } | undefined;

const line = { id: field(0), due: schemaField(date, ""), parts: each({ size: field(0) }) };
const lines = field(each(line, { keyOf: ({ id }) => id }), validate(notEmpty));
const fields = { name: field(""), tags: field<string[]>([]), group: { inner: each(line) }, lines };
const define = pipe(defineForm, withFields, withOutput);
const definition = define(({ name }: { name: string }) => ({ fields, defaultValues: { name }, onSubmit: (values) => values.lines.map(({ due }) => due) }));

interface Line {
  id: number;
  due: string;
  parts: { size: number }[];
}

describe("fieldRows", () => {
  it("types the rows with the fields' input", () => {
    const { form, dispose } = mountFields({ definition, engine, rows: fieldRows() }, { name: "" });
    const rows = form.rows("lines");
    expectTypeOf(rows).toEqualTypeOf<ArrayRows<Line>>();
    rows.insert(0, { id: 1, due: "", parts: [] });
    // @ts-expect-error A row is edited as a string.
    rows.insert(0, { id: 1, due: new Date(), parts: [] });
    // @ts-expect-error The row lacks its parts.
    rows.replace([{ id: 1, due: "" }]);
    expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, Date[]>>>();
    expectTypeOf(form.field("name").get().errors[0]?.path).toEqualTypeOf<readonly PropertyKey[] | undefined>();
    expectTypeOf(form).not.toHaveProperty("update");
    expectTypeOf(dispose).toEqualTypeOf<() => void>();
  });

  it("takes only top-level each fields", () => {
    expectTypeOf<EachKey<typeof fields>>().toEqualTypeOf<"lines">();
    const { form } = mountFields({ definition, engine, rows: fieldRows() }, { name: "" });
    // @ts-expect-error An array that isn't an each field has no rows.
    form.rows("tags");
    // @ts-expect-error Nor does one inside a group.
    form.rows("group");
    // @ts-expect-error There is no such field.
    form.rows("line");
  });

  it("is opt-in and keeps the other arguments checked", () => {
    expectTypeOf(mountFields({ definition, engine }, { name: "" }).form).not.toHaveProperty("rows");
    // @ts-expect-error The props are required.
    mountFields({ definition, engine, rows: fieldRows() });
    // @ts-expect-error The option is what fieldRows returns.
    mountFields({ definition, engine, rows: fieldRows }, { name: "" });
  });

  it("takes the cancel of checks keyed by row", () => {
    expectTypeOf(createAsyncChecks<Row>().cancel).toExtend<FieldRowsOptions["onStale"]>();
    fieldRows({ onStale: createAsyncChecks<Row>().cancel });
    // @ts-expect-error These checks are keyed by a string.
    fieldRows({ onStale: createAsyncChecks<string>().cancel });
  });
});
