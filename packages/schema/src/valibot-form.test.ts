// `withSchema` with real Valibot schemas, from core's public entries.
// `withValibot` is what a project writes to read defaults. It isn't an API of this package.
import { define, field, pipe, withFields, type DefinedForm, type HeadlessForm } from "@lunarhue/forms-core";
import { validate, withSchema, withValidation } from "@lunarhue/forms-core/plugins";
import * as v from "valibot";
import { describe, expect, expectTypeOf, it } from "vitest";
import { valibot, type ValibotSchema } from "./valibot.js";

const withValibot = () => withSchema({ defaultOf: (schema: ValibotSchema) => ({ value: valibot().schema.defaultValue(schema) }) });
const defineForm = pipe(define, withFields, withValidation, withValibot());
const required = validate((value: string) => (value ? undefined : { message: "Missing" }));

/** Mounts as the adapters do. */
function mount<Input, Output, Result, Members extends object>(
  definition: DefinedForm<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Members } },
): Members & Omit<HeadlessForm<Input, Awaited<Result>>, keyof Members> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Members & HeadlessForm<Input, Awaited<Result>>;
}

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
      schema: v.pipe(matching, v.transform(({ name, age }) => ({ label: name, next: age + 1 }))),
      fields: { name: field("Ada") },
      extraFields: { terms: field(false) },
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
    const form = mount(pipe(define, withFields, withValidation, withSchema())({ schema, defaultValues: { name: "admin" }, onSubmit: ({ name }) => name }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.field("").get().errors).toEqual([{ message: "Reserved", path: [""] }]);
    form.field("name").setValue("ada");
    expect(await form.submit()).toMatchObject({ result: "ada" });
  });
});

// Only compiled.
const invalid = () => {
  // @ts-expect-error the default is the schema's input
  defineForm({ schema: user, defaultValues: { age: 1 } });
  // @ts-expect-error the schema validates the name
  defineForm({ schema: user, fields: { name: field("", user.entries.name) } });
  // @ts-expect-error without defaultOf the form gives the defaults
  pipe(define, withFields, withValidation, withSchema())({ schema: user });
};

it("refuses what doesn't fit at compile time", () => {
  expect(invalid).toBeTypeOf("function");
});
