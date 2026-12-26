// A test of the 0.3 field declarations, not an API. It shows how small a Zod
// helper on top of `schemaField` can be. Core doesn't export the field modules
// yet, so this imports them by path. Only test files may do that: they are left
// out of the build, whose rootDir is `src`.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineForm } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate } from "../../core/src/fields/field.js";
import { fieldsetDefaults } from "../../core/src/fields/fieldset.js";
import { parseField, schemaField, type DefaultSchemaField } from "../../core/src/fields/schema.js";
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

/**
 * Declares a field from a Zod schema and starts it from the schema's default.
 * The second argument replaces that default, and is required when the schema
 * has none. Use `schemaField` to leave the default to the form.
 *
 * The default is made once per call. Declare a field that holds an object or an
 * array in the `define` callback, so that each instance gets its own.
 */
export function zodField<S extends ZodSchema>(schema: S, ...defaults: DefaultArgs<S>): DefaultSchemaField<S>;
export function zodField(schema: ZodSchema, ...defaults: [defaultValue?: unknown]): DefaultSchemaField {
  return schemaField(schema, defaults.length > 0 ? defaults[0] : inferDefault(schema));
}

const define = pipe(defineForm, withFields);

const address = z.object({ city: z.string(), tags: z.array(z.string()) });
const roles = z.enum(["admin", "user"]);
const amount = z.string().regex(/^\d+$/, "Digits only").transform(Number);
const contact = z.discriminatedUnion("type", [
  z.object({ type: z.literal("email"), email: z.string() }),
  z.object({ type: z.literal("phone"), phone: z.string(), extension: amount }),
]);

// A function, since a new row needs its own `labels`.
const line = () => ({
  sku: zodField(z.string().min(1, "Required")),
  amount: zodField(amount),
  labels: zodField(z.array(z.string())),
  role: schemaField(roles),
});

describe("inferred defaults", () => {
  it("fill a form that declares none itself", () => {
    const form = define(() => ({
      fields: {
        name: zodField(z.string().min(1)),
        subscribed: zodField(z.boolean()),
        address: zodField(address),
        contact: zodField(contact),
      },
    }));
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
    expect(parseField(due, due.defaultValue)).toMatchObject({ value: 7 });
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
  it("run their checks when parsed, not when declared", async () => {
    let calls = 0;
    const free = async (name: string) => {
      calls += 1;
      return name !== "admin";
    };
    const account = zodField(z.object({ user: z.string().refine(free, "Taken") }));
    expect(fieldsetDefaults({ account })).toStrictEqual({ account: { user: "" } });
    expect(calls).toBe(0);
    const taken = parseField(account, { user: "admin" });
    expect(taken).toBeInstanceOf(Promise);
    expect(await taken).toMatchObject({ issues: [{ message: "Taken", path: ["user"] }] });
    // Zod first tries a synchronous run, then starts over. A check that sends a request sends two.
    expect(calls).toBe(2);
    expect(await parseField(account, { user: "ada" })).toMatchObject({ value: { user: "ada" } });
  });
});

describe("instances", () => {
  it("get their own objects and arrays from a callback, also through a step", () => {
    const required = validate((value: { city: string }) => (value.city ? undefined : { message: "Required" }));
    const form = define(() => ({
      fields: { address: field(zodField(address), required), tags: zodField(z.array(z.string())) },
    }));
    const first = form.resolve().defaultValues;
    const second = form.resolve().defaultValues;
    first.address.city = "Paris";
    first.address.tags.push("home");
    first.tags.push("new");
    expect(second).toStrictEqual({ address: { city: "", tags: [] }, tags: [] });
    expect(form.resolve().defaultValues).toStrictEqual(second);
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
    expect(define({ fields: { lines: each(line()) } }).resolve().defaultValues).toStrictEqual({ lines: [] });
    const first = fieldsetDefaults(line(), { role: "admin" });
    const second = fieldsetDefaults(line(), { role: "user", sku: "b" });
    first.labels.push("new");
    expect(first).toStrictEqual({ sku: "", amount: "", labels: ["new"], role: "admin" });
    expect(second).toStrictEqual({ sku: "b", amount: "", labels: [], role: "user" });
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(line())).toThrow('"role" has no default.');
  });

  it("submit each row's output and report issues under its index", () => {
    const fields = { lines: each(line()) };
    const good = fieldsetDefaults(line(), { role: "user", sku: "a", amount: "2" });
    const bad = fieldsetDefaults(line(), { role: "user" });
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

// Each of these is a gap to close or document before a helper like this ships.
describe("limits", () => {
  it("shares an object default between instances when the field is declared outside the callback", () => {
    const form = define({ fields: { address: zodField(address) } });
    expect(form.resolve().defaultValues.address).toBe(form.resolve().defaultValues.address);
  });

  it("shares what is nested in an object the schema declares as its default, unless a function makes it", () => {
    const shared = address.default({ city: "Paris", tags: ["home"] });
    const first = zodField(shared).defaultValue;
    const second = zodField(shared).defaultValue;
    expect(first).toStrictEqual({ city: "Paris", tags: ["home"] });
    // Zod copies the default, but only one level deep.
    expect(second).not.toBe(first);
    expect(second?.tags).toBe(first?.tags);
    const fresh = address.default(() => ({ city: "Paris", tags: ["home"] }));
    expect(zodField(fresh).defaultValue).toStrictEqual(first);
    expect(zodField(fresh).defaultValue?.tags).not.toBe(zodField(fresh).defaultValue?.tags);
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
