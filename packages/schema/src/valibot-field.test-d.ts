import * as v from "valibot";
import { describe, expectTypeOf, it } from "vitest";
import { defineForm, type InputOf, type OutputOf, type ResultOf } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate, type FieldInput, type FieldOutput } from "../../core/src/fields/field.js";
import { fieldsetDefaults, type FieldsetInput, type FieldsetOutput } from "../../core/src/fields/fieldset.js";
import { schemaField, type DefaultSchemaField } from "../../core/src/fields/schema.js";
import type { SubmissionEngine } from "../../core/src/submission/engine.js";
import type { DeepReadonly } from "../../core/src/value.js";
import type { ValibotSchema } from "./valibot.js";
import { valibotField, type InferredField } from "./valibot-field.test.js";

const define = pipe(defineForm, withFields);
const defineOutput = pipe(defineForm, withFields, withOutput);
const amount = v.pipe(v.string(), v.transform(Number));
const roles = v.picklist(["admin", "user"]);
const address = v.object({ city: v.string(), tags: v.array(v.string()) });
declare const anySchema: ValibotSchema;
declare const engine: SubmissionEngine;

describe("valibotField", () => {
  it("keeps the schema's type and separates its input from its output", () => {
    const total = valibotField(amount);
    expectTypeOf(total).toEqualTypeOf<InferredField<typeof amount>>();
    expectTypeOf(total.createDefault).returns.toEqualTypeOf<string>();
    expectTypeOf(valibotField(amount, "1")).toEqualTypeOf<DefaultSchemaField<typeof amount>>();
    expectTypeOf<FieldInput<typeof total>>().toEqualTypeOf<string>();
    expectTypeOf<FieldOutput<typeof total>>().toEqualTypeOf<number>();
    const stepped = field(total, validate((value: string) => (value ? undefined : { message: "Required" })));
    expectTypeOf(stepped).toEqualTypeOf<InferredField<typeof amount>>();
  });

  it("needs no default when the schema supplies one", () => {
    expectTypeOf(valibotField(v.optional(v.number())).createDefault).returns.toEqualTypeOf<number | undefined>();
    expectTypeOf(valibotField(v.nullable(v.number())).createDefault).returns.toEqualTypeOf<number | null>();
    expectTypeOf(valibotField(v.nullish(roles)).createDefault).returns.toEqualTypeOf<"admin" | "user" | null | undefined>();
    expectTypeOf(valibotField(address).createDefault).returns.toEqualTypeOf<{ city: string; tags: string[] }>();
    valibotField(v.pipe(address, v.check(() => true)));
    valibotField(v.object({ count: v.optional(v.number(), 3), nested: address }));
    valibotField(v.variant("type", [v.object({ type: v.literal("a") }), v.object({ type: v.literal("b"), size: v.number() })]));
    valibotField(v.objectAsync({ user: v.pipeAsync(v.string(), v.checkAsync(async () => true)) }));
  });

  it("requires a default when the schema has none", () => {
    // @ts-expect-error A number has no empty value.
    valibotField(v.number());
    // @ts-expect-error A picklist doesn't say which option comes first.
    valibotField(roles);
    // @ts-expect-error One entry without a default leaves the whole object without one.
    valibotField(v.object({ name: v.string(), nested: v.object({ count: v.number() }) }));
    // @ts-expect-error The variant's first option has no default for its size.
    valibotField(v.variant("type", [v.object({ type: v.literal("b"), size: v.number() }), v.object({ type: v.literal("a") })]));
    // @ts-expect-error An exact optional entry can be missing but not undefined, which is what the adapter gives it.
    valibotField(v.object({ note: v.exactOptional(v.string()) }));
    // @ts-expect-error The adapter gives undefined, which the wrapper refuses.
    valibotField(v.nonOptional(v.optional(v.string())));
    // @ts-expect-error The adapter doesn't look inside a lazy schema.
    valibotField(v.lazy(() => v.string()));
    // @ts-expect-error The type doesn't say what kind of schema this is.
    valibotField(anySchema);
    expectTypeOf(valibotField(roles, "user").defaultValue).toEqualTypeOf<"admin" | "user">();
  });

  it("checks a given default against the input", () => {
    // @ts-expect-error The input is a string, although the output is a number.
    valibotField(amount, 1);
    // @ts-expect-error Undefined isn't a string.
    valibotField(v.string(), undefined);
    // @ts-expect-error Not one of the options.
    valibotField(roles, "guest");
    expectTypeOf(valibotField(v.optional(v.string(), "Ada"), undefined).defaultValue).toEqualTypeOf<string | undefined>();
  });
});

describe("forms", () => {
  const line = { sku: valibotField(v.string()), amount: valibotField(amount), role: schemaField(roles) };
  const fields = { address: valibotField(address), lines: each(line) };

  it("take their types from the schemas", () => {
    interface Line<A> {
      sku: string;
      amount: A;
      role: "admin" | "user";
    }
    type Address = v.InferInput<typeof address>;
    expectTypeOf<FieldsetInput<typeof fields>>().toEqualTypeOf<{ address: Address; lines: Line<string>[] }>();
    expectTypeOf<FieldsetOutput<typeof fields>>().toEqualTypeOf<{ address: Address; lines: Line<number>[] }>();
    // Without `withOutput` a submission still gets the input.
    define({ fields, onSubmit: (values) => expectTypeOf(values.lines).toEqualTypeOf<Line<string>[]>() });
    defineOutput({
      fields,
      onSubmit: (values, { input }) => {
        expectTypeOf(values).toEqualTypeOf<{ address: Address; lines: Line<number>[] }>();
        expectTypeOf(input.lines).toEqualTypeOf<Line<string>[]>();
      },
    });
  });

  it("type a new row's defaults", () => {
    expectTypeOf(fieldsetDefaults(line, { role: "user" })).toEqualTypeOf<FieldsetInput<typeof line>>();
    // @ts-expect-error The role was left to whoever adds the row.
    void (() => fieldsetDefaults(line));
    // @ts-expect-error The amount is edited as a string.
    fieldsetDefaults(line, { role: "user", amount: 1 });
  });

  it("take whole values as overrides", () => {
    const form = define({ fields, defaultValues: { address: { city: "Paris", tags: [] } } });
    expectTypeOf(form.resolve().defaultValues).toEqualTypeOf<FieldsetInput<typeof fields>>();
    // @ts-expect-error A schema's object is one field, so an override can't be partial as it was in 0.2.
    define({ fields, defaultValues: { address: { city: "Paris" } } });
  });

  it("need as const for a literal override made in a callback", () => {
    const role = valibotField(roles, "user");
    const form = define({ fields: { role }, defaultValues: { role: "admin" } });
    expectTypeOf(form.resolve().defaultValues).toEqualTypeOf<{ role: "admin" | "user" }>();
    define(() => ({ fields: { role }, defaultValues: { role: "admin" as const } }));
    // @ts-expect-error `withFields` lets the literal widen to string. A plain `schemaField` has the same problem.
    define(() => ({ fields: { role }, defaultValues: { role: "admin" } }));
  });

  it("edit the input and submit the output of nested rows and async schemas", () => {
    const code = v.pipeAsync(v.string(), v.checkAsync(async () => true), v.transform(Number));
    const parts = each({ code: valibotField(code), role: valibotField(roles, "user") });
    const definition = defineOutput(({ city }: { city: string }) => ({
      fields: { address: valibotField(address), lines: each({ amount: valibotField(amount), parts }) },
      defaultValues: { address: { city, tags: [] } },
      onSubmit: (values) => values.lines,
    }));
    type Role = "admin" | "user";
    interface Line<A> {
      amount: A;
      parts: { code: A; role: Role }[];
    }
    expectTypeOf<InputOf<typeof definition>["lines"]>().toEqualTypeOf<Line<string>[]>();
    expectTypeOf<OutputOf<typeof definition>["lines"]>().toEqualTypeOf<Line<number>[]>();
    expectTypeOf<ResultOf<typeof definition>>().toEqualTypeOf<Line<number>[]>();
    const { form } = mountFields({ definition, engine }, { city: "Paris" });
    expectTypeOf(form.get().values.lines).toEqualTypeOf<DeepReadonly<Line<string>[]>>();
    // @ts-expect-error Rows are edited as their input, not as the output.
    form.field("lines").setValue([{ amount: 1, parts: [] }]);
  });
});
