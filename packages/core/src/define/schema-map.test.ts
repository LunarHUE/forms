import { describe, expect, it, vi } from "vitest";
import { field, validate } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { define } from "./define.js";
import type { Definition } from "./definition.js";
import { fieldTiming } from "./field-timing.js";
import type { HeadlessForm } from "./headless.js";
import { pipe } from "./pipe.js";
import { makeWithUI } from "./ui.js";
import { withFields } from "./with-fields.js";
import { withSchema } from "./with-schema.js";
import { withReject } from "./with-submission.js";
import { withTimedValidation, withValidation } from "./with-validation.js";

const schemaOf = <Output>(check: (value: string) => StandardSchemaV1.Result<Output>): StandardSchemaV1<string, Output> => ({
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  "~standard": { version: 1, vendor: "test", validate: (value) => check(value as string) },
});
const text = schemaOf<string>((value) => (value ? { value } : { issues: [{ message: "Required" }] }));
const count = schemaOf<number>((value) => (Number(value) > 0 ? { value: Number(value) } : { issues: [{ message: "Not a number" }] }));
const required = validate((value: string) => (value ? undefined : { message: "Missing" }));

const checked = pipe(define, withFields, withValidation);
const withUI = makeWithUI(() => {});

/** Mounts as the adapters do. */
function mount<Input, Output, Result, Members extends object>(
  definition: Definition<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Members } },
): Members & Omit<HeadlessForm<Input, Awaited<Result>>, keyof Members> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Members & HeadlessForm<Input, Awaited<Result>>;
}

describe("a map of schemas after withSchema", () => {
  it("validates each field and submits the outputs", async () => {
    const defineForm = withSchema()(checked);
    const form = mount(defineForm({
      fields: { name: field("Ada", text), age: count, at: fieldset({ city: text }), extra: field("", required) },
      defaultValues: { age: "x", at: { city: "" } },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ name: "Ada", age: "x", at: { city: "" }, extra: "" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({
      age: [{ message: "Not a number", path: ["age"] }],
      at: [{ message: "Required", path: ["at", "city"] }],
      extra: [{ message: "Missing", path: ["extra"] }],
    });
    form.field("age").setValue("3");
    form.field("at").setValue({ city: "Oslo" });
    form.field("extra").setValue("yes");
    expect(await form.submit()).toMatchObject({ result: { name: "Ada", age: 3, at: { city: "Oslo" }, extra: "yes" } });
  });

  it("reads defaults for each instance, where nothing else gives one", () => {
    const defaultOf = vi.fn<(schema: typeof text) => { value: string }>(() => ({ value: "read" }));
    const defineKnown = withSchema({ defaultOf })(checked);
    const definition = defineKnown({ fields: { name: text, own: field("own", text), at: fieldset({ city: text }) }, defaultValues: { at: { city: "given" } } });
    expect(defaultOf).not.toHaveBeenCalled();
    for (const calls of [1, 2]) {
      expect(definition.resolve().defaultValues).toStrictEqual({ name: "read", own: "own", at: { city: "given" } });
      expect(defaultOf).toHaveBeenCalledTimes(calls);
    }
  });

  it("names the field that defaultOf has no default for", () => {
    const none = withSchema({ defaultOf: (_schema: StandardSchemaV1) => undefined })(checked);
    expect(() => none({ fields: { at: fieldset({ city: text }) } }).resolve()).toThrow('"at.city" has no default.');
  });

  it("takes the same map after withReject and withUI, from an object and a callback", () => {
    const base = withSchema()(checked);
    const config = { fields: { name: text, own: field("own", text) }, defaultValues: { name: "Ada" } };
    for (const defineForm of [base, withReject(base), withUI({})(base), withUI({})(withReject(base))]) {
      // The steps' own types differ. Each takes this config.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const loose = defineForm as unknown as (config: object) => { resolve(): { readonly defaultValues: object } };
      expect(loose(config).resolve().defaultValues).toStrictEqual({ name: "Ada", own: "own" });
      expect(loose(() => config).resolve().defaultValues).toStrictEqual({ name: "Ada", own: "own" });
    }
  });

  it("checks the fields on edits after withTimedValidation", () => {
    const { form } = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })), withSchema())({ fields: { age: field("1", count) } })["~mount"]();
    form.field("age").setValue("x");
    expect(form.field("age").get().errors).toMatchObject([{ message: "Not a number" }]);
    form.field("age").setValue("2");
    expect(form.validate()).toEqual({ status: "valid", output: { age: 2 } });
  });

  it("puts a rejection on its field after withReject", async () => {
    const { form } = pipe(define, withFields, withValidation, withSchema(), withReject)((props: { message: string }) => ({
      fields: { age: field("1", count) },
      onSubmit: (_values, { reject }) => reject({ age: { message: props.message } }),
    }))["~mount"]({ message: "Taken" });
    expect(await form.submit()).toMatchObject({ status: "rejected" });
    expect(form.field("age").get().errors).toMatchObject([{ message: "Taken" }]);
  });
});
