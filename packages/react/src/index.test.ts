import { expect, it } from "vitest";
import * as core from "@lunarhue/forms-core";
import * as corePlugins from "@lunarhue/forms-core/plugins";
import { mountForm } from "../../core/src/define/headless.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import { configOption, define, encodeSegment, field, fieldId, splitPath, withFields, type ConfigOption } from "./index.js";
import * as plugins from "./plugins.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

it("re-exports core", () => {
  expect(splitPath).toBe(core.splitPath);
});

it("re-exports core's field id encoder, which radio ids are built from", () => {
  expect(fieldId).toBe(core.fieldId);
  expect(fieldId("signup", ["address", "city"])).toBe("signup--address--city");
  expect(encodeSegment("a b")).toBe("a_20_b");
});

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

it("re-exports core's plugins entry, with the validation steps", () => {
  expect({ ...plugins }).toEqual({ ...corePlugins });
  expect(plugins.withValidation).toBe(corePlugins.withValidation);
});
