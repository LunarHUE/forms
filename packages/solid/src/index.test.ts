import { expect, it } from "vitest";
import * as core from "@lunarhue/forms-core";
import * as solid from "./index.js";
import { configOption, define, field, withFeature, withFields, type ConfigOption } from "./index.js";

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
  // The step gives `~mount` the type of the whole form.
  const { form } = withFeature(contact, "ready", () => true)["~mount"]({ name: "Ada" });
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Ada, Oslo" });
});

it("re-exports all of core, with the features, validation and web submit", () => {
  expect(solid).toMatchObject({ ...core });
  const { handleSubmit, validate, webSubmit, withFeatures, withHistory, withSchema, withTimedValidation, withValidation } = solid;
  for (const step of [handleSubmit, validate, webSubmit, withFeatures, withHistory, withSchema, withTimedValidation, withValidation]) expect(step).toBeTypeOf("function");
});
