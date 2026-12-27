// Schemas from Valibot as the fields of a form.
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { define, each, field, fieldset, pipe, schemaField, validate, validateWith, withFields, withRows, withSchema, withValidation } from "../../index.js";
import { mount } from "./fixtures/mount.js";
import { defaultOf } from "./fixtures/valibot.js";

const defineForm = pipe(define, withFields, withRows, withValidation, withSchema({ defaultOf }));

const address = v.object({ city: v.string(), tags: v.array(v.string()) });
const roles = v.picklist(["admin", "user"]);
const amount = v.pipe(v.string(), v.digits("Digits only"), v.transform(Number));
const contact = v.variant("type", [
  v.object({ type: v.literal("email"), email: v.string() }),
  v.object({ type: v.literal("phone"), phone: v.string(), extension: amount }),
]);

describe("defaults", () => {
  it("are read from the schemas, and parse", async () => {
    const fields = {
      name: v.pipe(v.string(), v.maxLength(9)),
      subscribed: v.boolean(),
      address,
      contact,
      note: v.optional(v.string()),
      age: v.nullable(v.number()),
      alias: v.nullish(v.string()),
      retries: v.optional(v.number(), 3),
      role: v.nullable(roles, "user"),
    };
    const form = mount(defineForm({ fields, onSubmit: (values) => values }));
    const start = {
      name: "",
      subscribed: false,
      address: { city: "", tags: [] },
      contact: { type: "email", email: "" },
      note: undefined,
      age: null,
      alias: undefined,
      retries: 3,
      role: "user",
    };
    expect(form.get().values).toStrictEqual(start);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: start });
  });

  it("are the transform's input", async () => {
    const form = mount(defineForm({ fields: { total: amount, due: v.optional(amount, "7") }, onSubmit: (values) => values }));
    expect(form.get().values).toStrictEqual({ total: "", due: "7" });
    form.field("total").setValue("x");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ total: [{ message: "Digits only", path: ["total"] }] });
    form.field("total").setValue("2");
    expect(await form.submit()).toMatchObject({ result: { total: 2, due: 7 } });
  });

  it("are replaced by the field's, also by undefined, which the schema still fills in", async () => {
    const form = mount(defineForm({
      fields: { role: field("user", roles), retries: field(undefined, v.optional(v.number(), 3)) },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ role: "user", retries: undefined });
    expect(await form.submit()).toMatchObject({ result: { role: "user", retries: 3 } });
  });

  it("are asked for when nothing gives one", () => {
    expect(() => defineForm({ fields: { role: roles } }).resolve()).toThrow('"role" has no default.');
  });
});

/** A step written by a project. It copies the field, as every step does. */
const labelled = <F extends object>(target: F) => ({ ...target, label: "Address" });

describe("instances", () => {
  it("get their own nested defaults when they share a field with steps", () => {
    const known = validate((value: { city: string }) => (value.city ? undefined : { message: "Required" }));
    const shared = field(schemaField(address), known, labelled, known);
    const definition = defineForm({
      fields: {
        billing: shared,
        nested: fieldset({ shipping: field(shared, labelled), place: v.object({ address, notes: v.array(v.string()) }) }),
      },
    });
    const empty = { city: "", tags: [] };
    const untouched = { billing: empty, nested: { shipping: empty, place: { address: empty, notes: [] } } };
    const first = definition.resolve().defaultValues;
    const second = definition.resolve().defaultValues;
    expect(first).toStrictEqual(untouched);
    first.billing.tags.push("home");
    first.nested.place.address.tags.push("work");
    first.nested.place.notes.push("new");
    // The two places that name the field in one instance are apart as well.
    expect(first.nested.shipping).toStrictEqual(empty);
    expect(second).toStrictEqual(untouched);
    expect(mount(definition).get().values).toStrictEqual(untouched);
  });

  it("override the schemas' defaults from their props", () => {
    const form = defineForm(({ city }: { city: string }) => ({
      fields: { name: v.string(), address, contact },
      defaultValues: { address: { city, tags: [] }, contact: { type: "phone" as const, phone: "1", extension: "2" } },
    }));
    expect(form.resolve({ city: "Paris" }).defaultValues).toStrictEqual({
      name: "",
      address: { city: "Paris", tags: [] },
      contact: { type: "phone", phone: "1", extension: "2" },
    });
    expect(form.resolve({ city: "Rome" }).defaultValues.address.city).toBe("Rome");
  });
});

/** An order whose SKUs an asynchronous schema looks up, two levels of rows down. */
function makeOrder() {
  const lookup = vi.fn<(sku: string) => Promise<boolean>>(async (sku) => sku !== "gone");
  const onSubmit = vi.fn<(values: unknown, input: unknown) => void>();
  const sku = v.pipeAsync(v.string(), v.checkAsync(lookup, "Unknown SKU"), v.transform((value) => ({ sku: value })));
  const max = validateWith(["max"], (value: string, order: { max: string }) =>
    Number(value) > Number(order.max) ? { message: `At most ${order.max}` } : undefined);
  const parts = each({ sku: field("", sku), size: field("", amount, max), max: field("9", amount) });
  const day = v.pipe(v.string(), v.isoDate("Not a date"), v.transform((value) => new Date(value)));
  const form = mount(defineForm({
    fields: { note: v.optional(v.pipe(v.string(), v.trim()), " none "), lines: each({ due: field("", day), parts }) },
    onSubmit: (values, { input }) => {
      onSubmit(values, input);
      // Compiles only if the rows have their schemas' output.
      return values.lines.map((line) => `${line.due.getUTCFullYear()} ${line.parts.map((part) => part.sku.sku + part.size.toFixed(1)).join()}`);
    },
  }));
  return { form, lookup, onSubmit };
}

describe("submission of nested rows", () => {
  const part = { sku: "a", size: "1", max: "9" };

  it("hands over the transformed output, while the form keeps the input", async () => {
    const { form, lookup, onSubmit } = makeOrder();
    const lines = [{ due: "2026-01-02", parts: [part, { sku: "b", size: "12", max: "20" }] }, { due: "2027-03-04", parts: [] }];
    form.field("lines").setValue(lines);
    const attempt = form.submit();
    // The lookups are still pending.
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await attempt).toEqual({ status: "succeeded", intent: undefined, result: ["2026 a1.0,b12.0", "2027 "] });
    expect(lookup.mock.calls.map(([sku]) => sku)).toEqual(["a", "b"]);
    const input = { note: " none ", lines };
    expect(onSubmit.mock.calls).toStrictEqual([[
      {
        note: "none",
        lines: [
          { due: new Date("2026-01-02"), parts: [{ sku: { sku: "a" }, size: 1, max: 9 }, { sku: { sku: "b" }, size: 12, max: 20 }] },
          { due: new Date("2027-03-04"), parts: [] },
        ],
      },
      input,
    ]]);
    expect(form.get().values).toStrictEqual(input);
  });

  it("makes no output while a row is refused, and gives each issue the row's path", async () => {
    const { form, onSubmit } = makeOrder();
    const bad = [part, { ...part, sku: "gone" }, { ...part, size: "x" }, { ...part, size: "10" }];
    form.field("lines").setValue([{ due: "2026-01-02", parts: [part] }, { due: "soon", parts: bad }]);
    expect(await form.submit()).toEqual({ status: "invalid", reason: "validation", intent: undefined });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.get().errors).toEqual({
      lines: [
        { message: "Not a date", path: ["lines", 1, "due"] },
        { message: "Unknown SKU", path: ["lines", 1, "parts", 1, "sku"] },
        { message: "Digits only", path: ["lines", 1, "parts", 2, "size"] },
        { message: "At most 9", path: ["lines", 1, "parts", 3, "size"] },
      ],
    });
    form.field("lines").setValue([{ due: "2026-01-02", parts: [part] }]);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: ["2026 a1.0"] });
    expect(form.get().errors).toEqual({});
  });
});
