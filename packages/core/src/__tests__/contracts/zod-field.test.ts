// Schemas from Zod as the fields of a form.
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { define, each, field, fieldset, pipe, schemaField, validate, withFields, withRows, withSchema, withValidation } from "../../index.js";
import { mount } from "./fixtures/mount.js";
import { defaultOf } from "./fixtures/zod.js";

const defineForm = pipe(define, withFields, withRows, withValidation, withSchema({ defaultOf }));

const address = z.object({ city: z.string(), tags: z.array(z.string()) });
const roles = z.enum(["admin", "user"]);
const amount = z.string().regex(/^\d+$/, "Digits only").transform(Number);
const contact = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), email: z.string() }),
  z.object({ type: z.literal("phone"), phone: z.string(), extension: amount }),
]);
const line = { sku: field("", z.string().min(1, "Required")), amount: field("", amount), role: schemaField(roles) };

describe("defaults", () => {
  it("are read from the schemas, and parse", async () => {
    const fields = {
      name: z.string(),
      subscribed: z.boolean(),
      address,
      contact,
      note: z.string().optional(),
      age: z.number().nullable(),
      retries: z.number().default(3),
    };
    const form = mount(defineForm({ fields, onSubmit: (values) => values }));
    const start = {
      name: "",
      subscribed: false,
      address: { city: "", tags: [] },
      contact: { type: "email", email: "" },
      note: undefined,
      age: null,
      retries: 3,
    };
    expect(form.get().values).toStrictEqual(start);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: start });
  });

  it("are the transform's input", async () => {
    const form = mount(defineForm({ fields: { total: amount, due: amount.prefault("7") }, onSubmit: (values) => values }));
    expect(form.get().values).toStrictEqual({ total: "", due: "7" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ total: [{ message: "Digits only", path: ["total"] }] });
    form.field("total").setValue("2");
    expect(await form.submit()).toMatchObject({ result: { total: 2, due: 7 } });
  });

  it("are replaced by the field's, also by undefined, which the schema still fills in", async () => {
    const form = mount(defineForm({
      fields: { role: field("user", roles), retries: field(undefined, z.number().default(3)) },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ role: "user", retries: undefined });
    expect(await form.submit()).toMatchObject({ result: { role: "user", retries: 3 } });
  });

  it("are asked for when nothing gives one", () => {
    expect(() => defineForm({ fields: { role: roles } }).resolve()).toThrow('"role" has no default.');
  });
});

describe("instances", () => {
  it("get their own defaults from one declaration, also through later steps", () => {
    const place = field(schemaField(address), validate((value: { city: string }) => (value.city ? undefined : { message: "Required" })));
    const definition = defineForm({ fields: { billing: place, nested: fieldset({ shipping: place }), tags: z.array(z.string()) } });
    const [first, second] = [mount(definition), mount(definition)];
    const { billing, nested, tags } = first.get().values;
    const start = { billing: { city: "", tags: [] }, nested: { shipping: { city: "", tags: [] } }, tags: [] };
    expect(first.get().values).toStrictEqual(start);
    // Neither another place in the same form nor another form holds these objects.
    for (const other of [nested.shipping, second.get().values.billing, second.get().values.nested.shipping]) {
      expect(other).not.toBe(billing);
      expect(other.tags).not.toBe(billing.tags);
    }
    expect(second.get().values.tags).not.toBe(tags);
    first.field("billing").setValue({ city: "Paris", tags: ["home"] });
    expect(second.get().values).toStrictEqual(start);
  });

  it("override the schemas' defaults from their props", () => {
    const form = defineForm(({ city }: { city: string }) => ({
      fields: { name: z.string(), address, contact },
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

/** A new schema with its own refinement, so that two runs can be compared. */
const account = () => {
  const free = vi.fn<(name: string) => Promise<boolean>>(async (name) => name !== "admin");
  return { free, schema: z.object({ user: z.string().refine((name) => free(name), "Taken") }) };
};

describe("an asynchronous schema", () => {
  it("doesn't run for a default, and its issues have the field's path", async () => {
    const { free, schema } = account();
    const form = mount(defineForm({ fields: { target: schema }, onSubmit: ({ target }) => target.user }));
    expect(form.get().values).toStrictEqual({ target: { user: "" } });
    expect(free).not.toHaveBeenCalled();
    form.field("target").setValue({ user: "admin" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("target").get().errors).toEqual([{ message: "Taken", path: ["target", "user"] }]);
    form.field("target").setValue({ user: "ada" });
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "ada" });
  });

  // How often Zod then calls a refinement is up to Zod, so this compares it with
  // a direct call. A count of its own here would fix Zod's behavior in place.
  it("runs once per submission", async () => {
    const [direct, submitted] = [account(), account()];
    await direct.schema["~standard"].validate({ user: "ada" });
    const run = vi.spyOn(submitted.schema["~standard"], "validate");
    const form = mount(defineForm({ fields: { target: field({ user: "ada" }, submitted.schema) } }));
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(run.mock.calls).toEqual([[{ user: "ada" }]]);
    expect(submitted.free.mock.calls).toEqual(direct.free.mock.calls);
  });
});

describe("submission", () => {
  const definition = defineForm({
    fields: { due: amount.prefault("7"), contact, lines: each(line) },
    defaultValues: {
      contact: { type: "phone", phone: "1", extension: "2" },
      lines: [{ sku: "a", amount: "3", role: "user" }],
    },
    // Adding these needs numbers, which only the output has.
    onSubmit: ({ due, contact: to, lines }) => ({
      sum: lines.reduce((sum, row) => sum + row.amount, due),
      extension: to.type === "phone" ? to.extension + 1 : undefined,
    }),
  });

  it("hands over the transformed output of a union and of rows, and keeps the input in the form", async () => {
    const form = mount(definition);
    const before = form.get().values;
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { sum: 10, extension: 3 } });
    expect(form.get().values).toBe(before);
    form.field("contact").setValue({ type: "email", email: "a@b.c" });
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { sum: 10, extension: undefined } });
  });

  it("puts a schema's issues on the field, with their full path", async () => {
    const form = mount(definition);
    form.field("contact").setValue({ type: "phone", phone: "1", extension: "x" });
    form.rows("lines").insert(1, { sku: "", amount: "", role: "admin" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({
      contact: [{ message: "Digits only", path: ["contact", "extension"] }],
      lines: [
        { message: "Required", path: ["lines", 1, "sku"] },
        { message: "Digits only", path: ["lines", 1, "amount"] },
      ],
    });
  });
});
