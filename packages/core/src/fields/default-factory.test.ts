import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { defaultFactory } from "./default-factory.js";
import { each } from "./each.js";
import { field, validate, type Field } from "./field.js";
import { fieldsetDefaults } from "./fieldset.js";
import { parseField, schemaField } from "./schema.js";

interface Address {
  city: string;
  tags: string[];
}

const addressSchema: StandardSchemaV1<Address, string> = {
  "~standard": {
    version: 1,
    vendor: "test",
    // The tests only parse addresses.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    validate: (value) => ({ value: (value as Address).city.toUpperCase() }),
  },
};
const inCity = (value: Address) => (value.city ? undefined : { message: "Required" });
const label = (text: string) => <F extends Field<unknown>>(target: F) => ({ ...target, label: text });

/** An address field with steps on both sides of the factory, and the factory's mock. */
function addressField() {
  const make = vi.fn<() => Address>(() => ({ city: "Oslo", tags: [] }));
  return { make, address: field(schemaField(addressSchema), label("Address"), defaultFactory(make), validate(inCity)) };
}

describe("the step", () => {
  it("keeps the schema, metadata and checks, and never calls the factory", () => {
    const { address, make } = addressField();
    const longer = field(address, label("Home"), validate(inCity));
    expect(address).toStrictEqual({
      "~field": true,
      schema: addressSchema,
      label: "Address",
      checks: [inCity],
      createDefault: make,
    });
    expect(longer).toStrictEqual({ ...address, label: "Home", checks: [inCity, inCity] });
    expect(longer.schema).toBe(addressSchema);
    expect(parseField(longer, { city: "Oslo", tags: [] })).toEqual({ value: "OSLO" });
    expect(make).not.toHaveBeenCalled();
  });

  it("doesn't change the field it extends", () => {
    const shared: string[] = [];
    const tags = field(shared);
    const own = field(tags, defaultFactory(() => ["a"]));
    expect(tags).not.toHaveProperty("createDefault");
    expect(fieldsetDefaults({ tags }).tags).toBe(shared);
    expect(fieldsetDefaults({ tags: own })).toStrictEqual({ tags: ["a"] });
  });

  it("lets the last factory win", () => {
    const first = vi.fn<() => string[]>(() => ["first"]);
    const none: string[] = [];
    const tags = field(none, defaultFactory(first), defaultFactory(() => ["last"]));
    expect(fieldsetDefaults({ tags })).toStrictEqual({ tags: ["last"] });
    expect(first).not.toHaveBeenCalled();
  });
});

describe("resolving", () => {
  it("calls the factory once for each path on every call", () => {
    const { address, make } = addressField();
    const fields = { billing: address, delivery: { address: field(address, label("Delivery")) } };
    const first = fieldsetDefaults(fields);
    expect(make).toHaveBeenCalledTimes(2);
    const second = fieldsetDefaults(fields);
    expect(make).toHaveBeenCalledTimes(4);
    expect(new Set([first.billing, first.delivery.address, second.billing, second.delivery.address]).size).toBe(4);
    first.billing.tags.push("a");
    expect(first.delivery.address.tags).toEqual([]);
    expect(second.billing.tags).toEqual([]);
  });

  it("doesn't call the factory for a supplied value, undefined included", () => {
    const make = vi.fn<() => string[] | undefined>(() => ["a"]);
    const fields = { tags: field(schemaOf<string[] | undefined>(), defaultFactory(make)) };
    const given = ["b"];
    expect(fieldsetDefaults(fields, { tags: given }).tags).toBe(given);
    expect(fieldsetDefaults(fields, { tags: undefined })).toStrictEqual({ tags: undefined });
    expect(make).not.toHaveBeenCalled();
    expect(fieldsetDefaults(fields, {})).toStrictEqual({ tags: ["a"] });
  });

  it("keeps a factory's undefined instead of the plain default", () => {
    const note = field(field<string | undefined>("a"), defaultFactory(() => undefined));
    expect(fieldsetDefaults({ note })).toStrictEqual({ note: undefined });
  });

  it("passes on what the factory throws", () => {
    const cause = new Error("No clock");
    const on = field(new Date(0), defaultFactory(() => {
      throw cause;
    }));
    expect(() => fieldsetDefaults({ on })).toThrow(cause);
  });

  it("makes new values for each row of `each`, and rows for the array", () => {
    const { address, make } = addressField();
    const members = each({ address });
    const team = field(members, defaultFactory(() => [fieldsetDefaults(members.row)]));
    expect(fieldsetDefaults({ members })).toStrictEqual({ members: [] });
    expect(make).not.toHaveBeenCalled();
    const first = fieldsetDefaults({ team });
    const second = fieldsetDefaults({ team });
    expect(first).toStrictEqual({ team: [{ address: { city: "Oslo", tags: [] } }] });
    expect(first.team[0]?.address).not.toBe(second.team[0]?.address);
    expect(make).toHaveBeenCalledTimes(2);
  });
});

it("gives each mounted form its own value, which a reset goes back to", async () => {
  const { address, make } = addressField();
  const define = pipe(defineForm, withFields);
  const customer = define({ fields: { billing: address, shipping: address }, onSubmit: (values) => values.billing.city });
  const order = define(({ city }: { city: string }) => ({
    fields: { address },
    defaultValues: { address: { city, tags: [] } },
    onSubmit: (values) => values.address.city,
  }));
  expect(make).not.toHaveBeenCalled();
  const a = mountForm({ definition: customer, engine: createSubmissionEngine });
  const b = mountForm({ definition: customer, engine: createSubmissionEngine });
  expect(make).toHaveBeenCalledTimes(4);
  const c = mountForm({ definition: order, engine: createSubmissionEngine }, { city: "Bergen" });
  const { billing, shipping } = a.form.get().values;
  expect(new Set([billing, shipping, b.form.get().values.billing, b.form.get().values.shipping]).size).toBe(4);

  a.form.field("billing").setValue({ city: "Paris", tags: ["x"] });
  expect(await a.form.submit()).toMatchObject({ status: "succeeded", result: "Paris" });
  expect(await b.form.submit()).toMatchObject({ status: "succeeded", result: "Oslo" });
  expect(await c.form.submit()).toMatchObject({ status: "succeeded", result: "Bergen" });
  a.form.reset();
  expect(a.form.get().values.billing).toBe(billing);
  expect(make).toHaveBeenCalledTimes(4);
  for (const { dispose } of [a, b, c]) dispose();
});

function schemaOf<Input>() {
  const schema: StandardSchemaV1<Input> = {
    // These tests don't run the schema.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: value as Input }) },
  };
  return schemaField(schema);
}
