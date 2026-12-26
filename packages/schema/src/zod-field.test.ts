// A test of the 0.3 field declarations, not an API. It shows how small a Zod
// helper on top of `schemaField` can be. Core doesn't export the field modules
// yet, so this imports them by path. Only test files may do that: they are left
// out of the build, whose rootDir is `src`.
import type { StandardSchemaV1 } from "@lunarhue/forms-core";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineForm } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { defaultFactory, type DefaultFactory } from "../../core/src/fields/default-factory.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate } from "../../core/src/fields/field.js";
import { fieldsetDefaults } from "../../core/src/fields/fieldset.js";
import { parseField, schemaField, type SchemaField } from "../../core/src/fields/schema.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import { validateFieldset } from "../../core/src/validation/fieldset.js";
import { zod, type ZodSchema } from "./zod.js";

/**
 * True when the 0.2 adapter starts `S` from a value its input type allows. Any
 * schema this doesn't list needs an explicit default, even if the adapter has one.
 */
type HasDefault<S> = S extends { readonly _zod: { readonly def: infer Def; readonly input: infer Input } }
  ? Def extends { readonly type: "string" | "boolean" | "array" | "literal" }
    ? true
    : // `.default()` holds an output, which a transform can make a different type from the input.
      Def extends { readonly type: "default" | "prefault"; readonly defaultValue: infer Value }
      ? [Value] extends [Input]
        ? true
        : false
      : Def extends { readonly type: "optional" | "nullable"; readonly innerType: infer Inner }
        ? Inner extends { readonly _zod: { readonly def: { readonly type: "default" | "prefault" } } }
          ? HasDefault<Inner>
          : [Def extends { readonly type: "nullable" } ? null : undefined] extends [Input]
            ? true
            : false
        : Def extends { readonly type: "pipe"; readonly in: infer In }
          ? HasDefault<In>
          : Def extends { readonly type: "object"; readonly shape: infer Shape }
            ? false extends { [K in keyof Shape]: HasDefault<Shape[K]> }[keyof Shape]
              ? false
              : true
            : Def extends { readonly discriminator: string; readonly options: readonly [infer First, ...unknown[]] }
              ? HasDefault<First>
              : false
  : false;

// Not one tuple with an optional item, which would also take an explicit undefined.
type DefaultArgs<S extends ZodSchema> = [HasDefault<S>] extends [true]
  ? [] | [defaultValue: z.input<S>]
  : [defaultValue: z.input<S>];

// Only the plugin object exposes the inference. The forms here don't install the plugin.
const inferDefault = (schema: ZodSchema) => zod().schema.defaultValue(schema);

export type ZodField<S extends ZodSchema> = SchemaField<S> & DefaultFactory<z.input<S>>;

/**
 * Declares a field from a Zod schema and starts it from the schema's default.
 * The second argument replaces that default, and is required when the schema
 * has none. Use `schemaField` to leave the default to the form.
 *
 * Every form instance infers the default again, so a field declared once can be
 * shared. The second argument isn't cloned. For a new object per instance, add
 * a `defaultFactory` step instead.
 */
export function zodField<S extends ZodSchema>(schema: S, ...defaults: DefaultArgs<S>): ZodField<S>;
export function zodField(schema: ZodSchema, ...defaults: [defaultValue?: unknown]): ZodField<ZodSchema> {
  return field(schemaField(schema), defaultFactory(() => (defaults.length > 0 ? defaults[0] : inferDefault(schema))));
}

const define = pipe(defineForm, withFields);
const defineOutput = pipe(defineForm, withFields, withOutput);
const engine = createSubmissionEngine;

const address = z.object({ city: z.string(), tags: z.array(z.string()) });
const roles = z.enum(["admin", "user"]);
const amount = z.string().regex(/^\d+$/, "Digits only").transform(Number);
const contact = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), email: z.string() }),
  z.object({ type: z.literal("phone"), phone: z.string(), extension: amount }),
]);

const line = {
  sku: zodField(z.string().min(1, "Required")),
  amount: zodField(amount),
  labels: zodField(z.array(z.string())),
  role: schemaField(roles),
};

/** A new schema with its own refinement, so that two runs can be compared. */
const account = () => {
  const free = vi.fn<(name: string) => Promise<boolean>>(async (name) => name !== "admin");
  return { free, schema: z.object({ user: z.string().refine((name) => free(name), "Taken") }) };
};

/** The same schema, with a record of what its Standard Schema validator is given. */
const recorded = <Input, Output>(schema: StandardSchemaV1<Input, Output>) => {
  const run = vi.fn<(value: unknown) => void>();
  const recording: StandardSchemaV1<Input, Output> = {
    "~standard": {
      version: 1,
      vendor: "zod",
      validate: (value) => {
        run(value);
        return schema["~standard"].validate(value);
      },
    },
  };
  return { run, schema: recording };
};

describe("inferred defaults", () => {
  it("fill a form that declares none itself", () => {
    const form = define({
      fields: {
        name: zodField(z.string().min(1)),
        subscribed: zodField(z.boolean()),
        address: zodField(address),
        contact: zodField(contact),
      },
    });
    expect(form.resolve().defaultValues).toStrictEqual({
      name: "",
      subscribed: false,
      address: { city: "", tags: [] },
      contact: { type: "email", email: "" },
    });
  });

  it("follow optional, nullable and default wrappers, and parse", () => {
    const fields = {
      note: zodField(z.string().optional()),
      age: zodField(z.number().nullable()),
      alias: zodField(z.string().nullish()),
      retries: zodField(z.number().default(3)),
      role: zodField(roles.default("user").nullable()),
    };
    const values = { note: undefined, age: null, alias: undefined, retries: 3, role: "user" };
    expect(fieldsetDefaults(fields)).toStrictEqual(values);
    expect(validateFieldset(fields, fieldsetDefaults(fields))).toStrictEqual({ status: "valid", output: values });
  });

  it("are the transform's input", () => {
    const total = zodField(amount);
    const due = zodField(amount.prefault("7"));
    expect(fieldsetDefaults({ total, due })).toStrictEqual({ total: "", due: "7" });
    expect(parseField(due, due.createDefault())).toMatchObject({ value: 7 });
    expect(parseField(total, "x")).toMatchObject({ issues: [{ message: "Digits only" }] });
  });
});

describe("discriminated unions", () => {
  it("parse and transform the option the value names", () => {
    const target = zodField(contact);
    expect(parseField(target, { type: "phone", phone: "1", extension: "2" })).toMatchObject({
      value: { type: "phone", phone: "1", extension: 2 },
    });
    expect(parseField(target, { type: "phone", phone: "1", extension: "x" })).toMatchObject({
      issues: [{ message: "Digits only", path: ["extension"] }],
    });
  });
});

describe("async schemas", () => {
  it("don't run their checks for a default", async () => {
    const { free, schema } = account();
    const target = zodField(schema);
    expect(fieldsetDefaults({ target })).toStrictEqual({ target: { user: "" } });
    expect(free).not.toHaveBeenCalled();
    expect(await parseField(target, { user: "admin" })).toMatchObject({ issues: [{ message: "Taken", path: ["user"] }] });
    expect(await parseField(target, { user: "ada" })).toMatchObject({ value: { user: "ada" } });
  });

  // How often Zod then calls a refinement is up to Zod, so these compare it with
  // a direct call. A count of its own here would fix Zod's behavior in place.
  it("are validated once by parseField, with the result of a direct call", async () => {
    const direct = account();
    const parsed = account();
    const { run, schema } = recorded(parsed.schema);
    const expected = await direct.schema["~standard"].validate({ user: "admin" });
    expect(await parseField(schemaField(schema), { user: "admin" })).toEqual(expected);
    expect(run.mock.calls).toEqual([[{ user: "admin" }]]);
    expect(parsed.free.mock.calls).toEqual(direct.free.mock.calls);
  });

  it("are validated once by a submission", async () => {
    const direct = account();
    const submitted = account();
    const { run, schema } = recorded(submitted.schema);
    await direct.schema["~standard"].validate({ user: "ada" });
    const definition = defineOutput({
      fields: { target: schemaField(schema, { user: "ada" }) },
      onSubmit: (values) => values.target.user,
    });
    const { form } = mountFields({ definition, engine });
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "ada" });
    expect(run.mock.calls).toEqual([[{ user: "ada" }]]);
    expect(submitted.free.mock.calls).toEqual(direct.free.mock.calls);
  });
});

describe("instances", () => {
  it("get their own defaults from one static declaration, also through later steps", () => {
    const place = field(zodField(address), validate((value: { city: string }) => (value.city ? undefined : { message: "Required" })));
    const definition = defineOutput({ fields: { billing: place, nested: { shipping: place }, tags: zodField(z.array(z.string())) } });
    const first = mountFields({ definition, engine }).form;
    const second = mountFields({ definition, engine }).form;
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

  it("override the inferred defaults from their props", () => {
    const form = define(({ city }: { city: string }) => ({
      fields: { name: zodField(z.string()), address: zodField(address), contact: zodField(contact) },
      defaultValues: { address: { city, tags: [] }, contact: { type: "phone" as const, phone: "1", extension: "2" } },
    }));
    expect(form.resolve({ city: "Paris" }).defaultValues).toStrictEqual({
      name: "",
      address: { city: "Paris", tags: [] },
      contact: { type: "phone", phone: "1", extension: "2" },
    });
    expect(form.resolve({ city: "Rome" }).defaultValues.address.city).toBe("Rome");
  });

  it("start from the helper's second argument, also when it is undefined", () => {
    const retries = zodField(z.number().default(3), undefined);
    const fields = { role: zodField(roles, "user"), name: zodField(z.string(), "Ada"), retries };
    expect(fieldsetDefaults(fields)).toStrictEqual({ role: "user", name: "Ada", retries: undefined });
    // The schema still fills in its own default when it parses.
    expect(parseField(retries, undefined)).toMatchObject({ value: 3 });
  });
});

describe("rows of each()", () => {
  it("start from their schemas and leave the rest to whoever adds the row", () => {
    expect(define({ fields: { lines: each(line) } }).resolve().defaultValues).toStrictEqual({ lines: [] });
    const first = fieldsetDefaults(line, { role: "admin" });
    const second = fieldsetDefaults(line, { role: "user", sku: "b" });
    first.labels.push("new");
    expect(first).toStrictEqual({ sku: "", amount: "", labels: ["new"], role: "admin" });
    expect(second).toStrictEqual({ sku: "b", amount: "", labels: [], role: "user" });
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(line)).toThrow('"role" has no default.');
  });

  it("submit each row's output and report issues under its index", () => {
    const fields = { lines: each(line) };
    const good = fieldsetDefaults(line, { role: "user", sku: "a", amount: "2" });
    const bad = fieldsetDefaults(line, { role: "user" });
    expect(validateFieldset(fields, { lines: [good] })).toStrictEqual({
      status: "valid",
      output: { lines: [{ sku: "a", amount: 2, labels: [], role: "user" }] },
    });
    expect(validateFieldset(fields, { lines: [good, bad] })).toMatchObject({
      status: "invalid",
      issues: [
        { path: ["lines", 1, "sku"], issue: { message: "Required" } },
        { path: ["lines", 1, "amount"], issue: { message: "Digits only" } },
      ],
    });
  });
});

describe("submission", () => {
  const definition = defineOutput(({ kind }: { kind: "email" | "phone" }) => ({
    fields: { due: zodField(amount.prefault("7")), contact: zodField(contact), lines: each(line) },
    defaultValues: {
      contact: kind === "phone" ? { type: "phone" as const, phone: "1", extension: "2" } : { type: "email" as const, email: "a@b.c" },
      lines: [fieldsetDefaults(line, { role: "user", sku: "a", amount: "3" })],
    },
    // Adding these needs numbers, which only the output has.
    onSubmit: ({ due, contact: to, lines }) => ({
      sum: lines.reduce((sum, row) => sum + row.amount, due),
      extension: to.type === "phone" ? to.extension + 1 : undefined,
    }),
  }));

  it("hands over the transformed output and keeps the input in the form", async () => {
    const { form } = mountFields({ definition, engine }, { kind: "phone" });
    const before = form.get().values;
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { sum: 10, extension: 3 } });
    expect(form.get().values).toStrictEqual(before);
    expect(before).toMatchObject({ due: "7", contact: { extension: "2" }, lines: [{ amount: "3" }] });
    const other = mountFields({ definition, engine }, { kind: "email" }).form;
    expect(await other.submit()).toMatchObject({ status: "succeeded", result: { sum: 10, extension: undefined } });
  });

  it("puts a schema's issues on the field, with their full path", async () => {
    const { form } = mountFields({ definition, engine }, { kind: "phone" });
    form.field("contact").setValue({ type: "phone", phone: "1", extension: "x" });
    form.field("lines").setValue([fieldsetDefaults(line, { role: "user", sku: "a" })]);
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({
      contact: [{ message: "Digits only", path: ["contact", "extension"] }],
      lines: [{ message: "Digits only", path: ["lines", 0, "amount"] }],
    });
  });
});

// Each of these is a gap to close or document before a helper like this ships.
describe("limits", () => {
  it("shares an object given as the second argument between instances", () => {
    const fields = { address: zodField(address, { city: "Paris", tags: [] }) };
    expect(fieldsetDefaults(fields).address).toBe(fieldsetDefaults(fields).address);
    // A later factory replaces the helper's.
    const fresh = { address: field(zodField(address), defaultFactory(() => ({ city: "Paris", tags: [] }))) };
    expect(fieldsetDefaults(fresh)).toStrictEqual(fieldsetDefaults(fields));
    expect(fieldsetDefaults(fresh).address).not.toBe(fieldsetDefaults(fresh).address);
  });

  it("shares what is nested in an object the schema declares as its default, unless a function makes it", () => {
    const shared = zodField(address.default({ city: "Paris", tags: ["home"] }));
    const first = shared.createDefault();
    const second = shared.createDefault();
    expect(first).toStrictEqual({ city: "Paris", tags: ["home"] });
    // Zod copies the default, but only one level deep.
    expect(second).not.toBe(first);
    expect(second?.tags).toBe(first?.tags);
    const fresh = zodField(address.default(() => ({ city: "Paris", tags: ["home"] })));
    expect(fresh.createDefault()).toStrictEqual(first);
    expect(fresh.createDefault()?.tags).not.toBe(fresh.createDefault()?.tags);
  });

  it("gets an output from the adapter when a transform comes before the default", () => {
    const due = amount.default(7);
    expect(inferDefault(due)).toBe(7);
    expect(due.safeParse(7).success).toBe(false);
    // `zodField` asks for the input instead.
    expect(parseField(zodField(due, "7"), "7")).toMatchObject({ value: 7 });
  });

  it("gets undefined from the adapter where the schema has no default", () => {
    // `zodField` asks for a default for each of these. An unknown input would also take undefined.
    for (const schema of [z.number(), roles, z.date(), z.lazy(() => z.string()), z.string().optional().nonoptional(), z.unknown()])
      expect(inferDefault(schema)).toBeUndefined();
    expect(inferDefault(z.object({ name: z.string(), count: z.number() }))).toStrictEqual({ name: "", count: undefined });
  });
});
