import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import * as zm from "zod/mini";
import { defineForm } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { withOutput } from "../../core/src/define/with-output.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate, type FieldInput, type FieldOutput } from "../../core/src/fields/field.js";
import { fieldsetDefaults, type FieldsetInput, type FieldsetOutput } from "../../core/src/fields/fieldset.js";
import { schemaField } from "../../core/src/fields/schema.js";
import type { ZodSchema } from "./zod.js";
import { zodField, type ZodField } from "./zod-field.test.js";

const define = pipe(defineForm, withFields);
const amount = z.string().transform(Number);
const roles = z.enum(["admin", "user"]);
const address = z.object({ city: z.string(), tags: z.array(z.string()) });
const contact = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), email: z.string() }),
  z.object({ type: z.literal("phone"), extension: amount }),
]);
declare const anySchema: ZodSchema;

describe("zodField", () => {
  it("keeps the schema's type and separates its input from its output", () => {
    const total = zodField(amount);
    expectTypeOf(total).toEqualTypeOf<ZodField<typeof amount>>();
    expectTypeOf(total.createDefault()).toEqualTypeOf<string>();
    expectTypeOf<FieldInput<typeof total>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof total>>().toEqualTypeOf<number>();
    const stepped = field(total, validate((value: string) => (value ? undefined : { message: "Required" })));
    expectTypeOf(stepped).toEqualTypeOf<ZodField<typeof amount>>();
  });

  it("types each option of a discriminated union", () => {
    const target = zodField(contact);
    expectTypeOf<FieldInput<typeof target>>().toEqualTypeOf<
      { type: "email"; email: string } | { type: "phone"; extension: string }
    >();
    expectTypeOf<FieldOutput<typeof target>>().toEqualTypeOf<
      { type: "email"; email: string } | { type: "phone"; extension: number }
    >();
  });

  it("needs no default when the schema supplies one", () => {
    expectTypeOf(zodField(z.number().optional()).createDefault()).toEqualTypeOf<number | undefined>();
    expectTypeOf(zodField(z.number().nullable()).createDefault()).toEqualTypeOf<number | null>();
    expectTypeOf(zodField(roles.nullish()).createDefault()).toEqualTypeOf<"admin" | "user" | null | undefined>();
    expectTypeOf(zodField(address).createDefault()).toEqualTypeOf<{ city: string; tags: string[] }>();
    const retries = zodField(z.number().default(3));
    expectTypeOf<FieldInput<typeof retries>>().toEqualTypeOf<number | undefined>();
    expectTypeOf<FieldOutput<typeof retries>>().toEqualTypeOf<number>();
    zodField(amount.prefault("7"));
    zodField(address.refine(async () => true));
    zodField(z.object({ count: z.number().default(3), nested: address }));
    zodField(zm.object({ name: zm.string(), note: zm.optional(zm.string()) }));
  });

  it("requires a default when the schema has none", () => {
    // @ts-expect-error A number has no empty value.
    zodField(z.number());
    // @ts-expect-error An enum doesn't say which option comes first.
    zodField(roles);
    // @ts-expect-error One entry without a default leaves the whole object without one.
    zodField(z.object({ name: z.string(), nested: z.object({ count: z.number() }) }));
    // @ts-expect-error The union's first option has no default for its size.
    zodField(z.discriminatedUnion("type", [z.object({ type: z.literal("b"), size: z.number() }), z.object({ type: z.literal("a") })]));
    // @ts-expect-error The default is the transform's output, a number, but the field is edited as a string.
    zodField(amount.default(7));
    // @ts-expect-error The wrapper takes the same default from inside.
    zodField(amount.default(7).optional());
    // @ts-expect-error An exact optional entry can be missing but not undefined, which is what the adapter gives it.
    zodField(z.object({ note: z.string().exactOptional() }));
    // @ts-expect-error The adapter gives undefined, which the wrapper refuses.
    zodField(z.string().optional().nonoptional());
    // @ts-expect-error The adapter doesn't look inside a lazy schema.
    zodField(z.lazy(() => z.string()));
    // @ts-expect-error The type doesn't say what kind of schema this is.
    zodField(anySchema);
    expectTypeOf(zodField(roles, "user").createDefault()).toEqualTypeOf<"admin" | "user">();
  });

  it("checks a given default against the input", () => {
    // @ts-expect-error The input is a string, although the output is a number.
    zodField(amount, 1);
    // @ts-expect-error Undefined isn't a string.
    zodField(z.string(), undefined);
    // @ts-expect-error Not one of the options.
    zodField(roles, "guest");
    expectTypeOf(zodField(z.string().default("Ada"), undefined).createDefault()).toEqualTypeOf<string | undefined>();
  });
});

describe("forms", () => {
  const line = { sku: zodField(z.string()), amount: zodField(amount), role: schemaField(roles) };
  const fields = { address: zodField(address), lines: each(line) };

  it("take their types from the schemas", () => {
    interface Line<A> {
      sku: string;
      amount: A;
      role: "admin" | "user";
    }
    type Address = z.input<typeof address>;
    expectTypeOf<FieldsetInput<typeof fields>>().toEqualTypeOf<{ address: Address; lines: Line<string>[] }>();
    expectTypeOf<FieldsetOutput<typeof fields>>().toEqualTypeOf<{ address: Address; lines: Line<number>[] }>();
    // Without `withOutput`, `onSubmit` takes the input.
    define({ fields, onSubmit: (values) => expectTypeOf(values.lines).toEqualTypeOf<Line<string>[]>() });
  });

  it("submit the schemas' output", () => {
    const defineOutput = pipe(defineForm, withFields, withOutput);
    defineOutput({
      fields: { ...fields, contact: zodField(contact) },
      onSubmit: (values, { input }) => {
        expectTypeOf(values.lines).toEqualTypeOf<{ sku: string; amount: number; role: "admin" | "user" }[]>();
        expectTypeOf(input.lines).toEqualTypeOf<{ sku: string; amount: string; role: "admin" | "user" }[]>();
        expectTypeOf(values.contact).toEqualTypeOf<z.output<typeof contact>>();
        if (values.contact.type === "phone") expectTypeOf(values.contact.extension).toEqualTypeOf<number>();
      },
    });
    // @ts-expect-error The default is the input, although the form submits a number.
    defineOutput({ fields: { total: zodField(amount) }, defaultValues: { total: 1 } });
  });

  it("type a new row's defaults", () => {
    expectTypeOf(fieldsetDefaults(line, { role: "user" })).toEqualTypeOf<FieldsetInput<typeof line>>();
    // @ts-expect-error The role was left to whoever adds the row.
    void (() => fieldsetDefaults(line));
    // @ts-expect-error The amount is edited as a string.
    fieldsetDefaults(line, { role: "user", amount: 1 });
  });

  it("take whole values as overrides", () => {
    const form = define(() => ({ fields, defaultValues: { address: { city: "Paris", tags: [] } } }));
    expectTypeOf(form.resolve().defaultValues).toEqualTypeOf<FieldsetInput<typeof fields>>();
    // @ts-expect-error A schema's object is one field, so an override can't be partial as it was in 0.2.
    define({ fields, defaultValues: { address: { city: "Paris" } } });
  });
});
