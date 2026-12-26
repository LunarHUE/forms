// A test of the 0.3 field declarations, not an API. It shows how small a
// Valibot helper on top of `schemaField` can be. Core doesn't export the field
// modules yet, so this imports them by path. Only test files may do that: they
// are left out of the build, whose rootDir is `src`.
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate } from "../../core/src/fields/field.js";
import { fieldsetDefaults } from "../../core/src/fields/fieldset.js";
import { parseField, schemaField, type DefaultSchemaField } from "../../core/src/fields/schema.js";
import { valibot, type ValibotSchema } from "./valibot.js";

/**
 * True when the 0.2 adapter starts `S` from a value its input type allows. It
 * reads the schema's type, not its input: a number and a number with a default
 * differ only there. A schema it doesn't know needs an explicit default.
 */
type HasDefault<S> = S extends { readonly type: "string" | "boolean" | "array" | "literal" }
  ? true
  : S extends { readonly type: "optional" | "undefinedable" | "nullable" | "nullish" }
    ? true
    : S extends {
          readonly type: "object" | "loose_object" | "strict_object" | "object_with_rest";
          readonly entries: infer Entries;
        }
      ? false extends { [K in keyof Entries]: HasDefault<Entries[K]> }[keyof Entries]
        ? false
        : true
      : S extends { readonly type: "variant"; readonly options: readonly [infer First, ...unknown[]] }
        ? HasDefault<First>
        : false;

// Not one tuple with an optional item, which would also take an explicit undefined.
type DefaultArgs<S extends ValibotSchema> = [HasDefault<S>] extends [true]
  ? [] | [defaultValue: v.InferInput<S>]
  : [defaultValue: v.InferInput<S>];

/**
 * Declares a field from a Valibot schema and starts it from the schema's
 * default. The second argument replaces that default, and is required when the
 * schema has none. Use `schemaField` to leave the default to the form.
 *
 * Each read of `defaultValue` infers it again, so instances don't share an
 * object or array. A step that copies the field reads it once and ends that.
 */
export function valibotField<S extends ValibotSchema>(schema: S, ...defaults: DefaultArgs<S>): DefaultSchemaField<S>;
export function valibotField(schema: ValibotSchema, ...defaults: [defaultValue?: unknown]): DefaultSchemaField {
  if (defaults.length > 0) return schemaField(schema, defaults[0]);
  return {
    ...schemaField(schema),
    get defaultValue() {
      // Only the plugin object exposes the inference. The form doesn't install the plugin.
      return valibot().schema.defaultValue(schema);
    },
  };
}

const define = pipe(defineForm, withFields);

const address = v.object({ city: v.string(), tags: v.array(v.string()) });
const roles = v.picklist(["admin", "user"]);
const amount = v.pipe(v.string(), v.digits("Digits only"), v.transform(Number));
const contact = v.variant("type", [
  v.object({ type: v.literal("email"), email: v.string() }),
  v.object({ type: v.literal("phone"), phone: v.string(), extension: v.number() }),
]);

describe("inferred defaults", () => {
  it("fill a form that declares none itself", () => {
    const form = define({
      fields: {
        name: valibotField(v.pipe(v.string(), v.minLength(1))),
        subscribed: valibotField(v.boolean()),
        address: valibotField(address),
        contact: valibotField(contact),
      },
    });
    expect(form.resolve().defaultValues).toStrictEqual({
      name: "",
      subscribed: false,
      address: { city: "", tags: [] },
      contact: { type: "email", email: "" },
    });
  });

  it("follow optional and nullable wrappers", () => {
    const fields = {
      note: valibotField(v.optional(v.string())),
      age: valibotField(v.nullable(v.number())),
      alias: valibotField(v.nullish(v.string())),
      retries: valibotField(v.optional(v.number(), 3)),
      role: valibotField(v.nullable(roles, "user")),
    };
    expect(fieldsetDefaults(fields)).toStrictEqual({
      note: undefined,
      age: null,
      alias: undefined,
      retries: 3,
      role: "user",
    });
  });

  it("are the transform's input", () => {
    const total = valibotField(amount);
    const due = valibotField(v.optional(amount, "7"));
    expect(fieldsetDefaults({ total, due })).toStrictEqual({ total: "", due: "7" });
    expect(parseField(due, due.defaultValue)).toMatchObject({ value: 7 });
    expect(parseField(total, "x")).toMatchObject({ issues: [{ message: "Digits only" }] });
  });

  it("work for async schemas, whose checks don't run", async () => {
    let calls = 0;
    const free = v.checkAsync(async (name: string) => {
      calls += 1;
      return name !== "admin";
    }, "Taken");
    const account = valibotField(v.objectAsync({ user: v.pipeAsync(v.string(), free) }));
    expect(fieldsetDefaults({ account })).toStrictEqual({ account: { user: "" } });
    expect(calls).toBe(0);
    expect(await parseField(account, { user: "admin" })).toMatchObject({ issues: [{ message: "Taken" }] });
    expect(await parseField(account, { user: "ada" })).toMatchObject({ value: { user: "ada" } });
  });
});

describe("instances", () => {
  it("get their own objects and arrays", () => {
    const form = define({ fields: { address: valibotField(address), tags: valibotField(v.array(v.string())) } });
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
      fields: { name: valibotField(v.string()), address: valibotField(address), contact: valibotField(contact) },
      defaultValues: { address: { city, tags: [] }, contact: { type: "phone" as const, phone: "1", extension: 2 } },
    }));
    expect(form.resolve({ city: "Paris" }).defaultValues).toStrictEqual({
      name: "",
      address: { city: "Paris", tags: [] },
      contact: { type: "phone", phone: "1", extension: 2 },
    });
    expect(form.resolve({ city: "Rome" }).defaultValues.address.city).toBe("Rome");
  });

  it("start from the helper's second argument, also when it is undefined", () => {
    const fields = {
      role: valibotField(roles, "user"),
      name: valibotField(v.string(), "Ada"),
      retries: valibotField(v.optional(v.number(), 3), undefined),
    };
    expect(fieldsetDefaults(fields)).toStrictEqual({ role: "user", name: "Ada", retries: undefined });
  });
});

describe("rows of each()", () => {
  const line = { sku: valibotField(v.string()), amount: valibotField(amount), labels: valibotField(v.array(v.string())) };

  it("start from their schemas", () => {
    const lines = each(line);
    expect(define({ fields: { lines } }).resolve().defaultValues).toStrictEqual({ lines: [] });
    const first = fieldsetDefaults(lines.row);
    const second = fieldsetDefaults(lines.row, { sku: "b" });
    first.labels.push("new");
    expect(first).toStrictEqual({ sku: "", amount: "", labels: ["new"] });
    expect(second).toStrictEqual({ sku: "b", amount: "", labels: [] });
  });

  it("can leave a default to whoever adds the row", () => {
    const members = each({ name: valibotField(v.string()), role: schemaField(roles) });
    expect(fieldsetDefaults(members.row, { role: "admin" })).toStrictEqual({ name: "", role: "admin" });
    // @ts-expect-error The role has no default.
    expect(() => fieldsetDefaults(members.row)).toThrow('"role" has no default.');
  });
});

// Each of these is a gap to close or document before a helper like this ships.
describe("limits", () => {
  it("shares the default once a step has copied the field", () => {
    const step = validate((value: { city: string }) => (value.city ? undefined : { message: "Required" }));
    const shared = field(valibotField(address), step);
    expect(fieldsetDefaults({ shared }).shared).toBe(fieldsetDefaults({ shared }).shared);
    // Declaring the fields in the callback gives each instance its own again.
    const form = define(() => ({ fields: { address: field(valibotField(address), step) } }));
    expect(form.resolve().defaultValues.address).not.toBe(form.resolve().defaultValues.address);
  });

  it("shares an object the schema declares as its default, unless a function makes it", () => {
    const shared = valibotField(v.optional(address, { city: "Paris", tags: [] }));
    expect(shared.defaultValue).toBe(shared.defaultValue);
    const fresh = valibotField(v.optional(address, () => ({ city: "Paris", tags: [] })));
    expect(fresh.defaultValue).toStrictEqual({ city: "Paris", tags: [] });
    expect(fresh.defaultValue).not.toBe(fresh.defaultValue);
  });

  it("ignores a default that is a promise", () => {
    const name = valibotField(v.optionalAsync(v.string(), async () => "Ada"));
    expect(name.defaultValue).toBeUndefined();
  });

  it("gets undefined from the adapter where the schema has no default", () => {
    const adapter = valibot().schema;
    // `valibotField` asks for a default for each of these. An unknown input would also take undefined.
    for (const schema of [v.number(), roles, v.date(), v.lazy(() => v.string()), v.nonOptional(v.optional(v.string())), v.unknown()])
      expect(adapter.defaultValue(schema)).toBeUndefined();
    expect(adapter.defaultValue(v.object({ name: v.string(), count: v.number() }))).toStrictEqual({ name: "", count: undefined });
  });
});
