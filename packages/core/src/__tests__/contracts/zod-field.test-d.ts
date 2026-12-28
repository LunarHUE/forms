import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import * as zm from "zod/mini";
import {
  define,
  each,
  field,
  pipe,
  schemaField,
  validate,
  withFields,
  withRows,
  withSchema,
  withValidation,
  type CheckedField,
  type DefaultSchemaField,
  type InputOf,
  type OutputOf,
  type ResultOf,
  type SchemaField,
} from "../../index.js";

const defineForm = pipe(define, withFields, withRows, withValidation, withSchema());
const amount = z.string().transform(Number);
const roles = z.enum(["admin", "user"]);
const address = z.object({ city: z.string(), tags: z.array(z.string()) });
const contact = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), email: z.string() }),
  z.object({ type: z.literal("phone"), extension: amount }),
]);
type Role = "admin" | "user";

describe("a field", () => {
  it("keeps the schema's type, also through steps", () => {
    const required = validate((value: string) => (value ? undefined : { message: "Required" }));
    expectTypeOf(field(schemaField(amount), required)).toEqualTypeOf<SchemaField<typeof amount> & CheckedField>();
    expectTypeOf(field("1", amount, required)).toEqualTypeOf<DefaultSchemaField<typeof amount> & CheckedField>();
  });

  it("checks a default against the input", () => {
    // @ts-expect-error The input is a string, although the output is a number.
    field(1, amount);
    // @ts-expect-error Undefined isn't a string.
    field(undefined, z.string());
    // @ts-expect-error Not one of the options.
    field("guest", roles);
    expectTypeOf(field(undefined, z.number().default(3)).defaultValue).toEqualTypeOf<number | undefined>();
  });
});

describe("a form", () => {
  const code = z.string().refine(async () => true).transform(Number);
  const parts = each({ code: field("", code), role: field("user", roles) });
  const definition = defineForm(({ city }: { city: string }) => ({
    fields: { address, contact, lines: each({ amount: field("", amount), parts }) },
    defaultValues: { address: { city, tags: [] }, contact: { type: "email" as const, email: "" } },
    onSubmit: (values) => values.lines,
  }));
  const { form } = definition["~mount"]();
  interface Line<A> {
    amount: A;
    parts: { code: A; role: Role }[];
  }

  it("is edited as the schemas' input and submits their output", () => {
    expectTypeOf<InputOf<typeof definition>["lines"]>().toEqualTypeOf<Line<string>[]>();
    expectTypeOf<OutputOf<typeof definition>["lines"]>().toEqualTypeOf<Line<number>[]>();
    expectTypeOf<ResultOf<typeof definition>>().toEqualTypeOf<Line<number>[]>();
    expectTypeOf<InputOf<typeof definition>["address"]>().toEqualTypeOf<z.input<typeof address>>();
    expectTypeOf<InputOf<typeof definition>["contact"]>().toEqualTypeOf<
      { type: "email"; email: string } | { type: "phone"; extension: string }
    >();
    expectTypeOf<OutputOf<typeof definition>["contact"]>().toEqualTypeOf<
      { type: "email"; email: string } | { type: "phone"; extension: number }
    >();
  });

  it("takes rows as their input", () => {
    expectTypeOf(form.rows("lines").get().items).toEqualTypeOf<readonly Line<string>[]>();
    form.rows("lines").insert(0, { amount: "1", parts: [] });
    // @ts-expect-error Not as the output.
    form.rows("lines").insert(0, { amount: 1, parts: [] });
  });

  it("takes whole values as overrides", () => {
    const made = defineForm({ fields: { address }, defaultValues: { address: { city: "Paris", tags: [] } } });
    expectTypeOf<InputOf<typeof made>>().toEqualTypeOf<{ address: { city: string; tags: string[] } }>();
    // @ts-expect-error A schema's object is one field, so an override can't be partial.
    defineForm({ fields: { address }, defaultValues: { address: { city: "Paris" } } });
    // @ts-expect-error The default is the input, although the form submits a number.
    defineForm({ fields: { total: amount }, defaultValues: { total: 1 } });
    // @ts-expect-error Without `defaultOf` the role needs a default.
    defineForm({ fields: { role: roles } });
  });

  it("needs as const for a literal override made in a callback", () => {
    const made = defineForm({ fields: { role: roles }, defaultValues: { role: "admin" } });
    expectTypeOf<InputOf<typeof made>>().toEqualTypeOf<{ role: Role }>();
    defineForm(() => ({ fields: { role: roles }, defaultValues: { role: "admin" as const } }));
    // @ts-expect-error The literal widens to string.
    defineForm(() => ({ fields: { role: roles }, defaultValues: { role: "admin" } }));
  });

  it("takes the schemas of zod/mini", () => {
    const made = defineForm({ fields: { user: zm.object({ name: zm.string(), note: zm.optional(zm.string()) }) }, defaultValues: { user: { name: "" } } });
    expectTypeOf<OutputOf<typeof made>["user"]["name"]>().toEqualTypeOf<string>();
  });
});
