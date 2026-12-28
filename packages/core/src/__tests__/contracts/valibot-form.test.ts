// `withSchema` with real Valibot schemas for a whole form.
import * as v from "valibot";
import { describe, expect, expectTypeOf, it } from "vitest";
import { define, field, pipe, validate, withFields, withSchema, withValidation } from "../../index.js";
import { mount } from "./fixtures/mount.js";
import { defaultOf, keysOf } from "./fixtures/valibot.js";
import { merge } from "../../define/merge.js";

const defineForm = pipe(define, withFields, withValidation, withSchema({ defaultOf, keysOf }));
const required = validate((value: string) => (value ? undefined : { message: "Missing" }));

const user = v.object({
  name: v.pipe(v.string(), v.minLength(1, "Required")),
  age: v.pipe(v.string(), v.digits("Digits only"), v.transform(Number)),
  tags: v.array(v.string()),
  password: v.string(),
  again: v.string(),
});
const matching = v.pipe(
  user,
  v.forward(v.partialCheck([["password"], ["again"]], ({ password, again }) => password === again, "Different"), ["again"]),
);

describe("a map of Valibot schemas", () => {
  it("spreads entries with an override and an extra field", async () => {
    const form = mount(defineForm({
      fields: { ...user.entries, name: field("Custom Override", user.entries.name), invite: field("", required) },
      defaultValues: { age: "1" },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ name: "Custom Override", age: "1", tags: [], password: "", again: "", invite: "" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    form.field("invite").setValue("x");
    expect(await form.submit()).toMatchObject({ result: { name: "Custom Override", age: 1, invite: "x" } });
  });
});

describe("a Valibot object for the form", () => {
  it("keeps its checks and transforms, and adds the extra fields", async () => {
    const form = mount(defineForm({
      fields: merge(v.pipe(matching, v.transform(({ name, age }) => ({ label: name, next: age + 1 }))), { name: field("Ada"), terms: field(false) }),
      defaultValues: { age: "36", again: "y" },
      onSubmit: (values) => {
        expectTypeOf(values).toEqualTypeOf<{ label: string; next: number; terms: boolean }>();
        return values;
      },
    }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ again: [{ message: "Different", path: ["again"] }] });
    form.field("again").setValue("");
    expect(await form.submit()).toMatchObject({ result: { label: "Ada", next: 37, terms: false } });
  });

  it("takes an asynchronous schema and one without defaults", async () => {
    const schema = v.pipeAsync(v.objectAsync({ name: v.string() }), v.checkAsync(async ({ name }) => name !== "admin", "Reserved"));
    const form = mount(pipe(define, withFields, withValidation, withSchema())({ fields: merge(schema), defaultValues: { name: "admin" }, onSubmit: ({ name }) => name }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("").get().errors).toEqual([{ message: "Reserved", path: [""] }]);
    form.field("name").setValue("ada");
    expect(await form.submit()).toMatchObject({ result: "ada" });
  });
});

// Only compiled.
const invalid = () => {
  // @ts-expect-error the default is the schema's input
  defineForm({ fields: merge(user), defaultValues: { age: 1 } });
  // @ts-expect-error the schema validates the name
  defineForm({ fields: merge(user, { name: field("", user.entries.name) }) });
  // @ts-expect-error without defaultOf the form gives the defaults
  pipe(define, withFields, withValidation, withSchema())({ fields: merge(user) });
};

it("refuses what doesn't fit at compile time", () => {
  expect(invalid).toBeTypeOf("function");
});
