import { describe, expect, it, vi } from "vitest";
import { field, validate, type Field } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import { mountDefinition } from "../fixtures/mount.js";
import { define } from "./define.js";
import { defineForm } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"]) => string;
}
const summary = configOption<Summary>("summary");
const required = (value: string) => (value ? undefined : { message: "Required" });
const limit = (max: number) => <F extends Field<string>>(target: F) => ({ ...target, maxLength: max });

const address = { street: field("", validate(required)), city: field("Oslo", limit(40)) };
const contact = { role: field(validate(required)), address: fieldset(address) };
const defineFields = pipe(define, withFields);

describe("starting values", () => {
  it("come from the fields, with the given ones on top", () => {
    const fields = { name: field(""), address: fieldset(address) };
    expect(defineFields({ fields }).resolve().defaultValues).toStrictEqual({ name: "", address: { street: "", city: "Oslo" } });
    expect(defineFields({ fields, defaultValues: { address: { city: "Bergen" } } }).resolve().defaultValues).toStrictEqual({
      name: "",
      address: { street: "", city: "Bergen" },
    });
    expect(defineFields({ fields: contact, defaultValues: { role: "admin" } }).resolve().defaultValues).toStrictEqual({
      role: "admin",
      address: { street: "", city: "Oslo" },
    });
  });

  it("have their own objects in every instance and every use of a fieldset", () => {
    const form = defineFields({ fields: { billing: fieldset(address), shipping: fieldset(address) }, defaultValues: { billing: { city: "Bergen" } } });
    const first = form.resolve().defaultValues;
    const second = form.resolve().defaultValues;
    first.billing.city = "Paris";
    first.shipping.city = "Rome";
    expect(second).toStrictEqual({ billing: { street: "", city: "Bergen" }, shipping: { street: "", city: "Oslo" } });
    expect(form.resolve().defaultValues).toStrictEqual(second);
    expect(address.city.defaultValue).toBe("Oslo");
  });

  it("take each instance's props", () => {
    const config = vi.fn<(role: string) => void>();
    const form = defineFields((props: { role: string; city?: string }) => {
      config(props.role);
      return {
        fields: contact,
        defaultValues: { role: props.role, address: props.city === undefined ? {} : { city: props.city } },
      };
    });
    expect(config).not.toHaveBeenCalled();
    const first = form.resolve({ role: "admin", city: "Bergen" });
    const second = form.resolve({ role: "user" });
    expect(config).toHaveBeenCalledTimes(2);
    expect(first.defaultValues).toStrictEqual({ role: "admin", address: { street: "", city: "Bergen" } });
    expect(first.props).toEqual({ role: "admin", city: "Bergen" });
    expect(second.defaultValues).toStrictEqual({ role: "user", address: { street: "", city: "Oslo" } });
  });

  it("name the field that has no default", () => {
    // @ts-expect-error The role has no default.
    const form = defineFields({ fields: contact });
    expect(() => form.resolve()).toThrow('"role" has no default.');
  });
});

it("keeps the declarations as they were given", () => {
  const { fields } = defineFields(() => ({ fields: contact, defaultValues: { role: "" } })).resolve();
  expect(fields).toBe(contact);
  expect(fields.address.city.maxLength).toBe(40);
  expect(fields.role.checks).toEqual([required]);
});

describe("a config without fields", () => {
  it("resolves as it does with defineForm", () => {
    const config = { defaultValues: { name: "Ada", tags: ["a"] }, onSubmit: () => 1 };
    expect(defineFields(config).resolve()).toStrictEqual(defineForm(config).resolve());
    expect(defineFields(config).resolve().defaultValues).toBe(config.defaultValues);
    const form = defineFields((props: { name: string }) => ({ defaultValues: { name: props.name } }));
    expect(form.resolve({ name: "Ada" })).toStrictEqual({ defaultValues: { name: "Ada" }, props: { name: "Ada" } });
  });
});

describe("composition", () => {
  it("takes other options before and after it", () => {
    for (const both of [pipe(defineForm, summary, withFields), pipe(defineForm, withFields, summary)]) {
      const resolved = both({ fields: { address: fieldset(address) }, summary: (values) => values.address.city }).resolve();
      expect(resolved.summary?.(resolved.defaultValues)).toBe("Oslo");
      const plain = both({ defaultValues: { name: "Ada" }, summary: (values) => values.name }).resolve();
      expect(plain.summary?.(plain.defaultValues)).toBe("Ada");
    }
    expect(pipe(defineForm, summary, withFields).optionNames).toEqual(["summary", "fields"]);
    expect(pipe(defineForm, withFields, summary).optionNames).toEqual(["fields", "summary"]);
    expect(defineFields.optionNames).toEqual(["fields"]);
    expect(defineForm).not.toHaveProperty("optionNames");
  });

  it("calls the define function it was given once for each form", () => {
    let calls = 0;
    const counted: typeof defineForm = (config) => {
      calls += 1;
      return defineForm(config);
    };
    pipe(counted, withFields)({ fields: address }).resolve();
    expect(calls).toBe(1);
  });

  it("refuses a second fields option", () => {
    interface Fields extends ConfigOption {
      readonly fields: string;
    }
    const other = configOption<Fields>("fields");
    // @ts-expect-error fields is already defined.
    expect(() => pipe(defineForm, withFields, withFields)).toThrow('Option "fields" is already defined.');
    // @ts-expect-error fields is already defined.
    expect(() => pipe(defineForm, withFields, summary, other)).toThrow('Option "fields" is already defined.');
    // @ts-expect-error fields is already defined.
    expect(() => pipe(defineForm, other, withFields)).toThrow('Option "fields" is already defined.');
  });
});

it("mounts independent forms that submit their own values", async () => {
  const definition = defineFields(({ role }: { role: string }) => ({
    fields: contact,
    defaultValues: { role },
    onSubmit: (values, { props }) => `${props.role}: ${values.role}, ${values.address.city}`,
  }));
  const a = mountDefinition(definition, { role: "admin" });
  const b = mountDefinition(definition, { role: "user" });
  a.form.field("address").setValue({ street: "", city: "Paris" });
  expect(await a.form.submit()).toMatchObject({ status: "succeeded", result: "admin: admin, Paris" });
  expect(await b.form.submit()).toMatchObject({ status: "succeeded", result: "user: user, Oslo" });
  a.form.reset();
  expect(a.form.get().values).toEqual({ role: "admin", address: { street: "", city: "Oslo" } });
  a.dispose();
  b.dispose();
});
