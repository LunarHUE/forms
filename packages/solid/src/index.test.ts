import { expect, it } from "vitest";
import * as core from "@lunarhue/forms-core";
import { mountForm } from "../../core/src/define/headless.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import * as solid from "./index.js";
import { configOption, define, field, withFields, type ConfigOption } from "./index.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

it("re-exports core's define and its custom definitions, which mount", async () => {
  expect([define, configOption, withFields, field]).toEqual([core.define, core.configOption, core.withFields, core.field]);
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

it("re-exports all of core, with the features, validation and web submit", () => {
  expect(solid).toMatchObject({ ...core });
  const { validate, webSubmit, withFeatures, withHistory, withSchema, withTimedValidation, withValidation } = solid;
  for (const step of [validate, webSubmit, withFeatures, withHistory, withSchema, withTimedValidation, withValidation]) expect(step).toBeTypeOf("function");
});
