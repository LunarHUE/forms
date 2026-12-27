import { expect, it } from "vitest";
import * as core from "@lunarhue/forms-core";
import * as react from "./index.js";
import { configOption, define, field, withFeature, withFields, type ConfigOption } from "./index.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

it("exports all of core next to its own hooks", () => {
  const { checkboxProps, FormProvider, textProps, useFieldPending, useFieldState, useForm, useFormContext, useRows, useSelector, useSubmitStatus, useTextRef, useWebSubmit, Subscribe, withUI, ...rest } = react;
  expect(rest).toEqual({ ...core });
  for (const hook of [checkboxProps, FormProvider, textProps, useFieldPending, useFieldState, useForm, useFormContext, useRows, useSelector, useSubmitStatus, useTextRef, useWebSubmit, Subscribe, withUI]) expect(hook).toBeTypeOf("function");
});

it("exports the validation, feature and submit steps from the one entry", () => {
  for (const step of [react.validate, react.withValidation, react.withSchema, react.withHistory, react.withStore, react.handleSubmit, react.webSubmit]) {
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
  // The step gives `~mount` the type of the whole form.
  const { form } = withFeature(contact, "ready", () => true)["~mount"]({ name: "Ada" });
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Ada, Oslo" });
});
