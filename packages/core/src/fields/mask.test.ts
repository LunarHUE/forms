import { describe, expect, it, vi } from "vitest";
import { define } from "../define/define.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withRows } from "../define/with-rows.js";
import { withSchema } from "../define/with-schema.js";
import { withTimedValidation, withValidation } from "../define/with-validation.js";
import { mountDefinition } from "../fixtures/mount.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { each } from "./each.js";
import { field, validate } from "./field.js";
import { fieldset } from "./fieldset.js";
import { mask } from "./mask.js";
import { merge } from "../define/merge.js";

const decimal = {
  input: (text: string) => text.replace(",", "."),
  blur: (text: string) => (/^\d+\.\d$/.test(text) ? `${text}0` : text),
};
const upper = mask((text) => text.toUpperCase());
const numeric: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (/^\d+(\.\d+)?$/.test(String(value)) ? { value: Number(value) } : { issues: [{ message: "Enter a number" }] }),
  },
};
const defineFields = pipe(define, withFields);
const defineRows = pipe(define, withFields, withRows);

function firstRow<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (!row) throw new Error("No row.");
  return row;
}

describe("a masked top-level field", () => {
  it("writes and returns the formatted text", () => {
    const { form } = mountDefinition(defineFields({ fields: { code: field("", upper) } }));
    const code = form.field("code");
    expect(code.handleInput?.("ab")).toBe("AB");
    expect(code.get()).toMatchObject({ value: "AB", dirty: true, touched: false });
    expect(form.field("code")).toBe(code);
  });

  it("formats on blur only with a blur function, without touching", () => {
    const { form } = mountDefinition(defineFields({ fields: { code: field("", upper), amount: field("", mask(decimal)) } }));
    expect(form.field("code")).not.toHaveProperty("formatBlur");
    const amount = form.field("amount");
    amount.handleInput?.("1,5");
    expect(amount.get().value).toBe("1.5");
    amount.formatBlur?.();
    expect(amount.get()).toMatchObject({ value: "1.50", touched: false });
  });

  it("isn't edited by a blur that changes nothing", () => {
    const { form } = mountDefinition(defineFields({ fields: { price: fieldset({ amount: field("1.50", mask(decimal)) }) } }));
    const amount = form.field("price").field("amount");
    amount.setErrors({ message: "Too low" });
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    amount.formatBlur?.();
    expect(listener).not.toHaveBeenCalled();
    expect(amount.get().errors).toMatchObject([{ message: "Too low" }]);
  });

  it("clears user errors on input, as setValue does", () => {
    const { form } = mountDefinition(defineFields({ fields: { code: field("", upper) } }));
    const code = form.field("code");
    code.setErrors({ message: "Taken" });
    code.handleInput?.("b");
    expect(code.get().errors).toEqual([]);
  });

  it("leaves setValue, reset and the starting value as they are", () => {
    const { form } = mountDefinition(defineFields({ fields: { code: field("start", upper) } }));
    const code = form.field("code");
    expect(code.get().value).toBe("start");
    code.setValue("plain");
    expect(code.get().value).toBe("plain");
    form.reset();
    expect(code.get()).toMatchObject({ value: "start", dirty: false });
    form.reset({ values: { code: "next" } });
    expect(code.get().value).toBe("next");
  });

  it("leaves a field without a mask alone, and shares one between forms", () => {
    const definition = defineFields({ fields: { code: field("", upper), note: field("") } });
    const { form } = mountDefinition(definition);
    const other = mountDefinition(definition).form;
    expect(form.field("note")).not.toHaveProperty("handleInput");
    form.field("code").handleInput?.("a");
    expect(other.field("code").get().value).toBe("");
  });

  it("uses the last mask, and keeps it through later steps", () => {
    const check = vi.fn<(value: string) => undefined>();
    const { form } = mountDefinition(pipe(define, withFields, withValidation)({ fields: { code: field(field("", mask(decimal)), upper, validate(check)) } }));
    expect(form.field("code").handleInput?.("a,b")).toBe("A,B");
    expect(form.field("code")).not.toHaveProperty("formatBlur");
  });

  it("does nothing on blur while the form holds no text", () => {
    const { form } = mountDefinition(defineFields({ fields: { amount: field("", mask(decimal)) } }));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    form.field("amount").setValue(undefined as never);
    expect(() => { form.field("amount").formatBlur?.(); }).not.toThrow();
    expect(form.field("amount").get().value).toBeUndefined();
  });
});

describe("a mask inside", () => {
  it("fieldsets at any depth", () => {
    const { form } = mountDefinition(
      defineFields({ fields: { order: fieldset({ note: field(""), price: fieldset({ amount: field("", mask(decimal)) }) }) } }),
    );
    const amount = form.field("order").field("price").field("amount");
    expect(amount.handleInput?.("2,5")).toBe("2.5");
    amount.formatBlur?.();
    expect(form.get().values).toEqual({ order: { note: "", price: { amount: "2.50" } } });
    expect(form.field("order")).not.toHaveProperty("handleInput");
    expect(form.field("order").field("note")).not.toHaveProperty("handleInput");
  });

  it("keyed rows, their fieldsets and their own rows, which it follows", () => {
    const tag = { label: field("", upper) };
    const line = { id: field(""), sku: field("", upper), price: fieldset({ amount: field("", mask(decimal)) }), tags: each(tag) };
    const { form } = mountDefinition(
      defineRows({
        fields: { lines: each(line, { keyOf: ({ id }) => id }) },
        defaultValues: {
          lines: [
            { id: "1", sku: "", price: { amount: "" }, tags: [{ label: "" }] },
            { id: "2", sku: "", price: { amount: "" }, tags: [] },
          ],
        },
      }),
    );
    const lines = form.rows("lines");
    const row = firstRow(lines.get().rows);
    const sku = lines.field(row, "sku");
    const amount = lines.field(row, "price").field("amount");
    const tags = lines.rows(row, "tags");
    const label = tags.field(firstRow(tags.get().rows), "label");
    lines.move(row, 1);
    expect(sku.handleInput?.("ab")).toBe("AB");
    amount.handleInput?.("3,5");
    amount.formatBlur?.();
    label.handleInput?.("new");
    expect(form.get().values.lines[1]).toEqual({ id: "1", sku: "AB", price: { amount: "3.50" }, tags: [{ label: "NEW" }] });
    expect(lines.field(row, "id")).not.toHaveProperty("handleInput");

    lines.remove(row);
    const { values } = form.get();
    expect(sku.handleInput?.("late")).toBe("LATE");
    amount.formatBlur?.();
    expect(form.get().values).toBe(values);
  });

  it("a row appended later", () => {
    const { form } = mountDefinition(defineRows({ fields: { lines: each({ sku: field("", upper) }) } }));
    const lines = form.rows("lines");
    lines.append();
    lines.field(firstRow(lines.get().rows), "sku").handleInput?.("x");
    expect(form.get().values.lines).toEqual([{ sku: "X" }]);
  });
});

describe("a mask with validation", () => {
  it("submits what the schema makes of the formatted text", async () => {
    const saved = vi.fn<(amount: number) => void>();
    const { form } = mountDefinition(
      pipe(define, withFields, withValidation)({
        fields: { amount: field("", numeric, mask(decimal)) },
        onSubmit: ({ amount }) => { saved(amount); },
      }),
    );
    form.field("amount").handleInput?.("1,5");
    form.field("amount").formatBlur?.();
    expect(form.get().values.amount).toBe("1.50");
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(saved).toHaveBeenCalledWith(1.5);
  });

  it("is checked after the blur has formatted it", () => {
    const check = vi.fn<(value: string) => undefined>();
    const { form } = mountDefinition(
      pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "blur" })))({ fields: { amount: field("", mask(decimal), validate(check)) } }),
    );
    const amount = form.field("amount");
    amount.handleInput?.("1,5");
    expect(check).not.toHaveBeenCalled();
    amount.formatBlur?.();
    amount.handleBlur();
    expect(check.mock.calls).toEqual([["1.50"]]);
    amount.handleInput?.("x");
    expect(check).toHaveBeenLastCalledWith("x");
  });

  it("works in a form with one schema", async () => {
    const schema: StandardSchemaV1<{ code: string }, { code: string }> = {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: value as { code: string } }) },
    };
    const { form } = mountDefinition(
      pipe(define, withFields, withValidation, withSchema())({ fields: merge(schema, { code: field("", upper) }), onSubmit: ({ code }) => code }),
    );
    form.field("code").handleInput?.("ab");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "AB" });
  });
});
