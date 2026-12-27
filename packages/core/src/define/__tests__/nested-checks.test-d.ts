import { describe, expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { EachRows } from "../../fields/keyed-rows.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { validateWhen } from "../../validation/conditions.js";
import { validateWith } from "../../validation/dependencies.js";
import type { CheckSiblings, FieldsetFailure, FieldsetResult } from "../../validation/fieldset.js";
import { validateAsync } from "../../validation/validate-async.js";
import { define as publicDefine } from "../define.js";
import { fieldTiming, type NestedBlur } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation } from "../with-validation.js";

declare const beside: (value: string, values: { kind: string }) => { message: string } | undefined;
declare const applies: (value: string, values: { kind: string }) => boolean;
declare const ask: (value: string) => Promise<{ message: string } | undefined>;
declare const overLimit: (value: number, values: { range: { max: number }; rows: readonly { value: string }[] }) => { message: string } | undefined;

const define = pipe(publicDefine, withFields, withRows, withTimedValidation(fieldTiming()));
const value = field("", validateWhen(["kind"], applies), validateWith(["kind"], beside), validateAsync(ask));
const row = { kind: field(""), value, inner: each({ kind: field(""), value }) };
const rows = each(row);
const range = fieldset({ min: field(0), max: field(9) });
const count = field(0, validateWith(["range", "rows"], overLimit));

interface Inner { kind: string; value: string }
interface Row extends Inner { inner: Inner[] }
type Validated<Output> = FieldsetResult<Output> | Promise<FieldsetResult<Output>>;

describe("nested checks in a timed form with rows", () => {
  it("keep the values, rows and scoped output typed", () => {
    const definition = define({ fields: { rows, range, count } });
    const { form } = mountDefinition(definition);
    expectTypeOf(form.rows("rows")).toEqualTypeOf<EachRows<typeof rows, NestedBlur>>();
    expectTypeOf(form.rows("rows").get().items).toEqualTypeOf<readonly Row[]>();
    expectTypeOf(form.validate(["rows", "range"])).toEqualTypeOf<Validated<{ rows: Row[]; range: { min: number; max: number } }>>();
    // A group's handle merges, so this keeps "min".
    form.field("range").setValue({ max: 1 });
    // @ts-expect-error The field is edited as a number.
    form.field("range").setValue({ max: "1" });
    // @ts-expect-error A nested field isn't a scope of its own.
    void form.validate(["range.max"]);
  });

  it("refuse a check that reads something outside its row or group", () => {
    expectTypeOf<{ rows: typeof rows }>().toExtend<CheckSiblings<{ rows: typeof rows }>>();
    expectTypeOf<{ value: typeof value }>().not.toExtend<CheckSiblings<{ value: typeof value }>>();
    // @ts-expect-error The row lacks "kind", which is only at the root.
    define({ fields: { kind: field(""), rows: each({ value }) } });
    // @ts-expect-error So does the nested row, though the one around it has it.
    define({ fields: { rows: each({ kind: field(""), inner: each({ value }) }) } });
    // @ts-expect-error "kind" is a number in this row.
    define({ fields: { rows: each({ kind: field(0), value }) } });
    // @ts-expect-error The group lacks "kind".
    define({ fields: { kind: field(""), group: fieldset({ value }) } });
  });

  it("refuse a check that reads a group or an array of another shape", () => {
    interface Fields { rows: typeof rows; range: typeof range; count: typeof count }
    expectTypeOf<Fields>().toExtend<CheckSiblings<Fields>>();
    expectTypeOf<Omit<Fields, "range">>().not.toExtend<CheckSiblings<Omit<Fields, "range">>>();
    // @ts-expect-error The group has no "max".
    define({ fields: { rows, range: fieldset({ min: field(0) }), count } });
    // @ts-expect-error The rows have no "value".
    define({ fields: { rows: each({ kind: field("") }), range, count } });
  });

  it("give onFailure the path and an unknown cause", () => {
    fieldTiming({
      onFailure: (failures) => {
        expectTypeOf(failures).toEqualTypeOf<readonly FieldsetFailure[]>();
        for (const { path, cause } of failures) {
          expectTypeOf(path).toEqualTypeOf<readonly PropertyKey[]>();
          expectTypeOf(cause).toEqualTypeOf<unknown>();
        }
      },
    });
  });
});
