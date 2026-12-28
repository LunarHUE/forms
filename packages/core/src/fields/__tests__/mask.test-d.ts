import { describe, expectTypeOf, it } from "vitest";
import { mask, type Mask } from "../../index.js";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { withRows } from "../../define/with-rows.js";
import { withValidation } from "../../define/with-validation.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { each } from "../each.js";
import { type CheckedField, type DefaultField, field, type UncheckedField, validate } from "../field.js";
import { fieldset } from "../fieldset.js";
import type { DefaultSchemaField } from "../schema.js";

declare const numeric: StandardSchemaV1<string, number>;
declare const decimal: Mask;
declare const literal: "a" | "b";
declare const required: (value: string) => undefined;
const upper = mask((text) => text.toUpperCase());

describe("mask", () => {
  it("keeps the type of the field", () => {
    expectTypeOf(field("", upper)).toEqualTypeOf<DefaultField<string, string> & UncheckedField>();
    expectTypeOf(field("", mask(decimal))).toEqualTypeOf<DefaultField<string, string> & UncheckedField>();
    expectTypeOf(field("", numeric, mask(decimal))).toEqualTypeOf<DefaultSchemaField<typeof numeric>>();
    expectTypeOf(field("", numeric, mask(decimal), validate(required))).toEqualTypeOf<DefaultSchemaField<typeof numeric> & CheckedField>();
  });

  it("types inline functions", () => {
    mask((text) => {
      expectTypeOf(text).toEqualTypeOf<string>();
      return text;
    });
    mask({ input: (text) => text.trim(), blur: (text) => text.trim() });
    // @ts-expect-error A mask returns text.
    mask((text) => text.length);
    // @ts-expect-error Input is required.
    mask({ blur: (text: string) => text });
  });

  it("refuses a field that doesn't take any string", () => {
    // @ts-expect-error The field holds a number.
    field(1, upper);
    // @ts-expect-error The mask could make another text.
    field(literal, upper);
    expectTypeOf(upper).toBeCallableWith(field(""));
  });

  it("puts optional members on every kind of handle, and the schema's output in onSubmit", () => {
    const amount = field("", numeric, mask(decimal));
    const { form } = mountDefinition(
      pipe(define, withFields, withRows, withValidation)({
        fields: { amount, price: fieldset({ amount }), lines: each({ amount, price: fieldset({ amount }) }) },
        onSubmit(values) {
          expectTypeOf(values.amount).toEqualTypeOf<number>();
          expectTypeOf(values.lines[0]?.price.amount).toEqualTypeOf<number | undefined>();
        },
      }),
    );
    type Input = ((this: void, text: string) => string) | undefined;
    const lines = form.rows("lines");
    const [row] = lines.get().rows;
    if (!row) return;
    expectTypeOf(form.field("amount").handleInput).toEqualTypeOf<Input>();
    expectTypeOf(form.field("price").field("amount").handleInput).toEqualTypeOf<Input>();
    expectTypeOf(lines.field(row, "amount").handleInput).toEqualTypeOf<Input>();
    expectTypeOf(lines.field(row, "price").field("amount").formatBlur).toEqualTypeOf<((this: void) => void) | undefined>();
  });
});
