import { expect, expectTypeOf, it } from "vitest";
import {
  createFormUI,
  define,
  each,
  extendFormUI,
  field,
  pipe,
  validate,
  withFeatures,
  withFields,
  withHistory,
  withReject,
  withRowErrors,
  withRows,
  withSubmission,
  withValidation,
  type BoundUI,
  type ConfigOption,
  type FieldsDefine,
  type FormUI,
  type InputOf,
} from "../index.js";
import { makeWithUI } from "./ui.js";
import { zodReader } from "../zod.js";
import { z } from "zod";
import { merge } from "./merge.js";
import { withSchema } from "./with-schema.js";

const base = createFormUI({
  fields: { Text: (props: { field: { value: string }; label: string }) => props.label },
  components: { Save: (_props: { form: object; old: boolean }) => "base" },
});
const machine = { components: { Save: (_props: { form: object; label: string }) => "machine" } };
const local = { components: { Reset: () => "reset" } };
const withUI = makeWithUI((form, ui) => Object.assign(form, ui.components));

it("binds each collection once and leaves the base collection intact", () => {
  const make = pipe(define, withFields, withValidation, withUI(base), withUI(machine));
  const definition = make({ fields: { name: field("") }, ui: local, onSubmit: values => values.name.length });
  expectTypeOf<InputOf<typeof definition>>().toEqualTypeOf<{ name: string }>();
  type UI = BoundUI<typeof definition>;
  expectTypeOf<Parameters<UI["Save"]>[0]>().toEqualTypeOf<{ label: string }>();
  expectTypeOf<Parameters<UI["Text"]>[0]["name"]>().toEqualTypeOf<"name" | undefined>();
  const mounted = {};
  definition["~bindUI"](mounted);
  expect(mounted).toEqual({ ...machine.components, ...local.components });
  expect(definition["~ui"].fields.Text).toBe(base.fields.Text);
  expect(make({ fields: { name: field("") } })["~ui"].components).toEqual(machine.components);
  expect(base.components.Save({ form: {}, old: true })).toBe("base");
  expect(definition.resolve().defaultValues).toEqual({ name: "" });
});

it("keeps UI off a shared definition and supports per-definition overrides", () => {
  const shared = define({ defaultValues: { name: "" } });
  const decorated = pipe(shared, withUI(base), withUI(machine));
  expect(decorated["~ui"]).toEqual(extendFormUI(base, machine));
  expect(shared).not.toHaveProperty("~ui");
  expect(decorated.resolve).toBe(shared.resolve);
  expect(() => extendFormUI(base, { components: { Text: () => null } })).toThrow("Duplicate");
});

it("preserves schema defaults and types", () => {
  const make = pipe(define, withFields, withValidation, withSchema(zodReader), withUI(base));
  const definition = make({ fields: merge(z.object({ name: z.string().default("Ada") })), ui: machine });
  expect(definition.resolve().defaultValues).toEqual({ name: "Ada" });
  expectTypeOf<InputOf<typeof definition>>().toEqualTypeOf<{ name: string | undefined }>();
});

it("supports a plain factory and a props callback", () => {
  const make = pipe(define, withUI(base));
  const definition = make((props: { name: string }) => ({ defaultValues: { name: props.name } }));
  expect(definition.resolve({ name: "Ada" }).defaultValues.name).toBe("Ada");
  expectTypeOf(definition["~ui"]).toExtend<FormUI>();
});

it("wraps a submission step and keeps its intent and reject", async () => {
  const make = pipe(define, withFields, withRows, withSubmission<{ action: "save" | "publish" }>(), withRowErrors, withUI(base));
  const definition = make({
    fields: { name: field(""), axes: each({ id: field("x") }) },
    defaultValues: { axes: [{ id: "x" }] },
    submitDefaults: { action: "save" },
    ui: local,
    onSubmit: (values, { intent, reject }) => {
      if (intent.action === "publish") reject({ "axes.0.id": { message: "Taken" } });
      return values.name + intent.action;
    },
  });
  const { form, dispose } = definition["~mount"]();
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "save" });
  expect(await form.submit({ action: "publish" })).toMatchObject({ status: "rejected" });
  expect(Object.keys(definition["~ui"].components)).toEqual(["Save", "Reset"]);
  dispose();
});

it("wraps a define function of your own, with the UI that it already has", () => {
  const named = (config: { readonly name: string }) => pipe(define, withFields, withReject, withUI(base))({ fields: { name: field(config.name) } });
  const definition = pipe(named, withUI(machine))({ name: "Ada", ui: local });
  expect(definition.resolve().defaultValues).toEqual({ name: "Ada" });
  expect(definition["~ui"]).toEqual({ fields: base.fields, components: { ...machine.components, ...local.components } });
  const pair = pipe((first: string, last: string) => define({ defaultValues: { first, last } }), withUI(base));
  expect(pair("Ada", "Lovelace").resolve().defaultValues).toEqual({ first: "Ada", last: "Lovelace" });
});

it("keeps UI and features whichever is added first", () => {
  const make = pipe(define, withFields, withSubmission<{ action: string }>(), withUI(base));
  const featured = withFeatures(make({ fields: { name: field("Ada") }, submitDefaults: { action: "save" }, ui: local }), withHistory());
  const later = withUI(machine)(featured);
  const { form, dispose } = later["~mount"]();
  form.field("name").setValue("Grace");
  form.history.undo();
  expect(form.get().values.name).toBe("Ada");
  expect(later["~ui"].components).toEqual({ ...machine.components, ...local.components });
  const bound = {};
  featured["~bindUI"](bound);
  expect(bound).toEqual({ ...base.components, ...local.components });
  dispose();
});

it("doesn't skip a step between two uses of withUI", () => {
  // The types refuse it. The later steps copy the properties of the function before them.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const before = withUI(base)(pipe(define, withFields)) as unknown as FieldsDefine<ConfigOption>;
  const required = validate((value: string) => (value ? undefined : { message: "Required" }));
  const definition = pipe(before, withValidation, withUI(machine))({ fields: { name: field("", required) } });
  expect(definition["~ui"].components).toEqual(machine.components);
  expect(definition.resolve()).toHaveProperty("~validation");
});
