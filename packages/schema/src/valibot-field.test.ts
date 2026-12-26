// A test of the 0.3 field declarations, not an API. It shows how small a
// Valibot helper on top of `schemaField` can be. Core doesn't export the field
// modules yet, so this imports them by path. Only test files may do that: they
// are left out of the build, whose rootDir is `src`.
import * as v from "valibot";
import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { defaultFactory, type DefaultFactory } from "../../core/src/fields/default-factory.js";
import { each } from "../../core/src/fields/each.js";
import { field, validate, type Field } from "../../core/src/fields/field.js";
import { fieldsetDefaults } from "../../core/src/fields/fieldset.js";
import { parseField, schemaField, type DefaultSchemaField, type SchemaField } from "../../core/src/fields/schema.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import { validateWith } from "../../core/src/validation/dependencies.js";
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

/** A schema field that infers a new default for each form instance. */
export interface InferredField<S extends ValibotSchema> extends SchemaField<S>, DefaultFactory<v.InferInput<S>> {}

/**
 * Declares a field from a Valibot schema and starts it from the schema's
 * default, inferred again for every use of the field in every instance. Steps
 * keep that, so a shared declaration never shares an object or array.
 *
 * The second argument replaces the inferred default, and is required when the
 * schema has none. It is one value that every instance shares. For an object
 * or array add `defaultFactory` instead. Use `schemaField` to leave the default
 * to the form.
 */
export function valibotField<S extends ValibotSchema>(schema: S, defaultValue: v.InferInput<S>): DefaultSchemaField<S>;
export function valibotField<S extends ValibotSchema>(
  schema: S,
  ...missing: [HasDefault<S>] extends [true] ? [] : [defaultValue: v.InferInput<S>]
): InferredField<S>;
export function valibotField(schema: ValibotSchema, ...defaults: [defaultValue?: unknown]): SchemaField {
  if (defaults.length > 0) return schemaField(schema, defaults[0]);
  // Only the plugin object exposes the inference. The form doesn't install the plugin.
  return field(schemaField(schema), defaultFactory(() => valibot().schema.defaultValue(schema)));
}

const define = pipe(defineForm, withFields);
const defineOutput = pipe(defineForm, withFields, withOutput);
const engine = createSubmissionEngine;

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
    expect(parseField(due, due.createDefault())).toMatchObject({ value: 7 });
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

/** A step written by a project. It copies the field, as every step does. */
const labelled = <F extends Field<unknown>>(target: F) => ({ ...target, label: "Address" });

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

  it("get their own nested defaults when they share a field with steps", () => {
    const known = validate((value: { city: string }) => (value.city ? undefined : { message: "Required" }));
    const place = v.object({ address, notes: v.array(v.string()) });
    const shared = field(valibotField(address), known, labelled, known);
    const fields = { billing: shared, nested: { shipping: field(shared, labelled), place: field(valibotField(place), labelled) } };
    const definition = defineOutput({ fields });
    const empty = { city: "", tags: [] };
    const untouched = { billing: empty, nested: { shipping: empty, place: { address: empty, notes: [] } } };
    const first = definition.resolve().defaultValues;
    const second = definition.resolve().defaultValues;
    expect(first).toStrictEqual(untouched);
    first.billing.tags.push("home");
    first.nested.place.address.tags.push("work");
    first.nested.place.notes.push("new");
    // The two places that name the field in one instance are apart as well.
    expect(first.nested.shipping).toStrictEqual(empty);
    expect(second).toStrictEqual(untouched);
    const mounted = [mountFields({ definition, engine }), mountFields({ definition, engine })].map(({ form }) => form.get().values);
    expect(mounted).toStrictEqual([untouched, untouched]);
    expect(mounted[0]?.billing.tags).not.toBe(mounted[1]?.billing.tags);
    expect(mounted[0]?.nested.place.address).not.toBe(mounted[1]?.nested.place.address);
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

/** An order whose SKUs an asynchronous schema looks up, two levels of rows down. */
function makeOrder() {
  const lookup = vi.fn<(sku: string) => Promise<boolean>>(async (sku) => sku !== "gone");
  const onSubmit = vi.fn<(values: unknown, input: unknown) => void>();
  const sku = v.pipeAsync(v.string(), v.checkAsync(lookup, "Unknown SKU"), v.transform((value) => ({ sku: value })));
  const max = validateWith(["max"], (value: string, order: { max: string }) =>
    Number(value) > Number(order.max) ? { message: `At most ${order.max}` } : undefined);
  const part = { sku: valibotField(sku), size: field(valibotField(amount), max), max: valibotField(amount, "9") };
  const line = { due: valibotField(v.pipe(v.string(), v.isoDate("Not a date"), v.transform((day) => new Date(day)))), parts: each(part) };
  const definition = defineOutput(({ city }: { city: string }) => ({
    fields: {
      address: valibotField(address),
      note: valibotField(v.optional(v.pipe(v.string(), v.trim()), " none ")),
      role: valibotField(roles, "user"),
      lines: each(line),
    },
    defaultValues: { address: { city, tags: [] }, role: "admin" as const },
    onSubmit: (values, { input }) => {
      onSubmit(values, input);
      // Compiles only if the rows have their schemas' output.
      return values.lines.map(({ due, parts }) => `${due.getUTCFullYear()} ${parts.map(({ sku: found, size }) => found.sku + size.toFixed(1)).join()}`);
    },
  }));
  const mount = (city: string) => mountFields({ definition, engine }, { city });
  return { line, lookup, onSubmit, mount };
}

describe("submitted output", () => {
  it("has nested rows transformed, while the form keeps their input", async () => {
    const { line, lookup, onSubmit, mount } = makeOrder();
    const { form } = mount("Paris");
    const parts = [fieldsetDefaults(line.parts.row, { sku: "a", size: "1" }), fieldsetDefaults(line.parts.row, { sku: "b", size: "12", max: "20" })];
    const lines = [fieldsetDefaults(line, { due: "2026-01-02", parts }), fieldsetDefaults(line, { due: "2027-03-04" })];
    form.field("lines").setValue(lines);
    const input = { address: { city: "Paris", tags: [] }, note: " none ", role: "admin", lines };
    const attempt = form.submit();
    // The lookups are still pending.
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await attempt).toEqual({ status: "succeeded", intent: undefined, result: ["2026 a1.0,b12.0", "2027 "] });
    expect(lookup.mock.calls.map(([sku]) => sku)).toEqual(["a", "b"]);
    expect(onSubmit.mock.calls).toStrictEqual([[
      {
        address: { city: "Paris", tags: [] },
        note: "none",
        role: "admin",
        lines: [
          { due: new Date("2026-01-02"), parts: [{ sku: { sku: "a" }, size: 1, max: 9 }, { sku: { sku: "b" }, size: 12, max: 20 }] },
          { due: new Date("2027-03-04"), parts: [] },
        ],
      },
      input,
    ]]);
    expect(form.get().values).toStrictEqual(input);
  });

  it("isn't made while a row is refused, and each issue has the row's path", async () => {
    const { line, onSubmit, mount } = makeOrder();
    const { form } = mount("Paris");
    const good = fieldsetDefaults(line.parts.row, { sku: "a", size: "1" });
    const bad = [good, { ...good, sku: "gone" }, { ...good, size: "x" }, { ...good, size: "10" }];
    form.field("lines").setValue([{ due: "2026-01-02", parts: [good] }, { due: "soon", parts: bad }]);
    expect(await form.submit()).toEqual({ status: "invalid", reason: "validation", intent: undefined });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.get().errors).toEqual({
      lines: [
        { message: "Not a date", path: ["lines", 1, "due"] },
        { message: "Unknown SKU", path: ["lines", 1, "parts", 1, "sku"] },
        { message: "Digits only", path: ["lines", 1, "parts", 2, "size"] },
        { message: "At most 9", path: ["lines", 1, "parts", 3, "size"] },
      ],
    });
    form.field("lines").setValue([{ due: "2026-01-02", parts: [good] }]);
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: ["2026 a1.0"] });
    expect(form.get().errors).toEqual({});
  });

  it("starts from each instance's own overrides", async () => {
    const { onSubmit, mount } = makeOrder();
    const [paris, rome] = [mount("Paris").form, mount("Rome").form];
    paris.field("role").setValue("user");
    expect(await rome.submit()).toMatchObject({ status: "succeeded", result: [] });
    expect(await paris.submit()).toMatchObject({ status: "succeeded", result: [] });
    expect(onSubmit.mock.calls.map(([values]) => values)).toMatchObject([
      { address: { city: "Rome" }, role: "admin" },
      { address: { city: "Paris" }, role: "user" },
    ]);
  });
});

// Each of these is a gap to close or document before a helper like this ships.
describe("limits", () => {
  it("shares an object the schema declares as its default, unless a function makes it", () => {
    const fields = {
      shared: valibotField(v.optional(address, { city: "Paris", tags: [] })),
      fresh: valibotField(v.optional(address, () => ({ city: "Paris", tags: [] }))),
    };
    const first = fieldsetDefaults(fields);
    const second = fieldsetDefaults(fields);
    expect(first.shared).toBe(second.shared);
    expect(first.fresh).toStrictEqual({ city: "Paris", tags: [] });
    expect(first.fresh).not.toBe(second.fresh);
  });

  it("shares an object given as the second argument, unless a factory replaces it", () => {
    const given = valibotField(address, { city: "Paris", tags: [] });
    const made = field(given, defaultFactory(() => ({ city: "Rome", tags: [] })));
    const first = fieldsetDefaults({ given, made });
    const second = fieldsetDefaults({ given, made });
    expect(first.given).toBe(second.given);
    expect(first.made).toStrictEqual({ city: "Rome", tags: [] });
    expect(first.made).not.toBe(second.made);
  });

  it("ignores a default that is a promise", () => {
    const name = valibotField(v.optionalAsync(v.string(), async () => "Ada"));
    expect(name.createDefault()).toBeUndefined();
  });

  it("gets undefined from the adapter where the schema has no default", () => {
    const adapter = valibot().schema;
    // `valibotField` asks for a default for each of these. An unknown input would also take undefined.
    for (const schema of [v.number(), roles, v.date(), v.lazy(() => v.string()), v.nonOptional(v.optional(v.string())), v.unknown()])
      expect(adapter.defaultValue(schema)).toBeUndefined();
    expect(adapter.defaultValue(v.object({ name: v.string(), count: v.number() }))).toStrictEqual({ name: "", count: undefined });
  });
});
