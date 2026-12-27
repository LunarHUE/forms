import { describe, expect, it } from "vitest";
import { define } from "../define/define.js";
import { mountDefinition } from "../fixtures/mount.js";
import { field, validate, type Field } from "./field.js";
import { fieldset, fieldsetDefaults } from "./fieldset.js";

const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

const address = { street: field("", validate(required)), city: field("Oslo", limit(40)) };
const extension = { name: field(""), contact: { role: field(validate(required)), phone: field("") } };

describe("a complete fieldset", () => {
  it("resolves nested, falsy and undefined defaults", () => {
    const values = fieldsetDefaults({ on: field(false), note: field(undefined), none: field(null), address, empty: {} });
    expect(values).toStrictEqual({ on: false, note: undefined, none: null, address: { street: "", city: "Oslo" }, empty: {} });
  });

  it("builds new containers on every call and for every use", () => {
    const tags = ["a"];
    const customer = { billing: address, shipping: address, tags: field(tags) };
    const first = fieldsetDefaults(customer);
    const second = fieldsetDefaults(customer);
    expect(first).toStrictEqual(second);
    expect(first).not.toBe(second);
    expect(first.billing).not.toBe(second.billing);
    expect(first.billing).not.toBe(first.shipping);
    first.billing.city = "Bergen";
    expect(first.shipping.city).toBe("Oslo");
    expect(address.city.defaultValue).toBe("Oslo");
    // A field's own value belongs to the field, as `field` documents.
    expect(first.tags).toBe(tags);
  });

  it("lets outside defaults replace its own", () => {
    const given = { address: { city: "Bergen" } };
    const set = { address, note: field<string | undefined>("a") };
    const values = fieldsetDefaults(set, { ...given, note: undefined });
    expect(values).toStrictEqual({ address: { street: "", city: "Bergen" }, note: undefined });
    expect(values.address).not.toBe(given.address);
  });

  it("leaves out names it doesn't declare", () => {
    const loaded = { street: "Main", city: "Bergen", id: 7 };
    expect(fieldsetDefaults(address, loaded)).toStrictEqual({ street: "Main", city: "Bergen" });
  });

  it("treats inherited names as fields like any other", () => {
    const values = fieldsetDefaults({ ["__proto__"]: field("a"), constructor: field("b") });
    expect(Object.entries(values)).toEqual([["__proto__", "a"], ["constructor", "b"]]);
    expect(Object.getPrototypeOf(values)).toBe(Object.prototype);
    // @ts-expect-error The field has no default.
    expect(() => fieldsetDefaults({ toString: field(validate(required)) })).toThrow('"toString" has no default.');
  });
});

describe("a fieldset that extends a schema", () => {
  it("takes the defaults it lacks", () => {
    expect(fieldsetDefaults(extension, { contact: { role: "admin" } })).toStrictEqual({
      name: "",
      contact: { role: "admin", phone: "" },
    });
    const optional = { note: field(validate((_value: string | undefined) => undefined)) };
    expect(fieldsetDefaults(optional, { note: undefined })).toStrictEqual({ note: undefined });
  });

  it("names the field when a default is missing", () => {
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(extension)).toThrow('"contact.role" has no default. Declare one on the field or pass it in.');
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(extension, { contact: {} })).toThrow('"contact.role" has no default.');
  });
});

it("refuses what isn't a fieldset or its defaults", () => {
  // @ts-expect-error A bare value isn't a field.
  expect(() => fieldsetDefaults({ a: { b: "" } })).toThrow('"a.b" must be a field or a plain object of fields.');
  // @ts-expect-error Rows aren't supported.
  expect(() => fieldsetDefaults({ rows: [address] })).toThrow('"rows" must be a field or a plain object of fields.');
  // @ts-expect-error The address is an object.
  expect(() => fieldsetDefaults({ address }, { address: undefined })).toThrow('"address" needs a plain object of defaults.');
  // @ts-expect-error The defaults are an object.
  expect(() => fieldsetDefaults(address, null)).toThrow("The fieldset needs a plain object of defaults.");
});

it("shares a nested fieldset between two forms", async () => {
  const customer = define(() => ({
    defaultValues: fieldsetDefaults({ name: field(""), address }),
    onSubmit: (values) => `${values.name}, ${values.address.city}`,
  }));
  const order = define(({ city }: { city: string }) => ({
    defaultValues: fieldsetDefaults({ total: field(0), delivery: { address } }, { delivery: { address: { city } } }),
    onSubmit: (values) => values.delivery.address.city,
  }));
  const a = mountDefinition(customer);
  const b = mountDefinition(customer);
  const c = mountDefinition(order, { city: "Bergen" });
  expect(a.form.get().values.address).not.toBe(b.form.get().values.address);

  a.form.field("name").setValue("Ada");
  a.form.field("address").setValue({ street: "Main", city: "Paris" });
  expect(await a.form.submit()).toMatchObject({ status: "succeeded", result: "Ada, Paris" });
  expect(await b.form.submit()).toMatchObject({ status: "succeeded", result: ", Oslo" });
  expect(await c.form.submit()).toMatchObject({ status: "succeeded", result: "Bergen" });
  for (const { dispose } of [a, b, c]) dispose();
});

describe("fieldset", () => {
  it("copies the map, whose names and fields stay the same", () => {
    const map = { city: field(""), zip: field("1") };
    const group = fieldset(map);
    expect(group).not.toBe(map);
    expect(Object.keys(group)).toEqual(["city", "zip"]);
    expect(group.city).toBe(map.city);
    expect(Object.getOwnPropertySymbols(map)).toEqual([]);
  });

  it("gives the same defaults as a plain map, with new objects for each use", () => {
    const map = { city: field("Oslo"), geo: fieldset({ lat: field(1) }) };
    const group = fieldset(map);
    const values = fieldsetDefaults({ billing: group, shipping: group, plain: map }, { shipping: { geo: { lat: 2 } } });
    expect(values).toStrictEqual({
      billing: { city: "Oslo", geo: { lat: 1 } },
      shipping: { city: "Oslo", geo: { lat: 2 } },
      plain: { city: "Oslo", geo: { lat: 1 } },
    });
    expect(values.billing.geo).not.toBe(values.plain.geo);
  });
});
