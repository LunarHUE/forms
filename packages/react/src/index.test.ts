import { expect, it } from "vitest";
import * as core from "@lunarhue/forms-core";
import { mountForm } from "../../core/src/define/headless.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import * as react from "./index.js";
import { configOption, define, field, withFields, type ConfigOption } from "./index.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

it("exports all of core next to its own hooks", () => {
  const { useFieldPending, useFieldState, useForm, useRows, useTextRef, useWebSubmit, ...rest } = react;
  expect(rest).toEqual({ ...core });
  for (const hook of [useFieldPending, useFieldState, useForm, useRows, useTextRef, useWebSubmit]) expect(hook).toBeTypeOf("function");
});

it("exports the validation, feature and submit steps from the one entry", () => {
  for (const step of [react.validate, react.withValidation, react.withSchema, react.withHistory, react.withStore, react.webSubmit]) {
    expect(step).toBeTypeOf("function");
  }
});

it("mounts custom definitions made with core's define", async () => {
  const labelled = configOption<Label>("label")(withFields(define));
  const contact = labelled(({ name }: { name: string }) => ({
    fields: { name: field(""), city: field("Oslo") },
    defaultValues: { name },
    onSubmit: (values) => `${values.name}, ${values.city}`,
    label: (values) => values.name,
  }));
  expect(contact.resolve({ name: "Ada" }).label({ name: "Grace", city: "" })).toBe("Grace");
  const { form } = mountForm({ definition: contact, engine: createSubmissionEngine }, { name: "Ada" });
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Ada, Oslo" });
});
