import { describe, expect, it } from "vitest";
import { defineForm } from "./define/definition.js";
import { mountForm } from "./define/headless.js";
import { configOption, define, field, pipe, withFields, type ConfigOption } from "./index.js";
import { createSubmissionEngine } from "./submission/engine.js";
import { pipe as validatorPipe } from "./validate-timing.js";

interface Summary extends ConfigOption {
  readonly summary: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}

const engine = createSubmissionEngine;
const withSummary = configOption<Summary>("summary");

describe("define", () => {
  it("is defineForm itself", () => {
    expect(define).toBe(defineForm);
  });

  it("mounts a static config", async () => {
    const contact = define({ defaultValues: { name: "Ada" }, onSubmit: (values) => `saved ${values.name}` });
    const { form } = mountForm({ definition: contact, engine });
    form.field("name").setValue("Grace");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "saved Grace" });
  });

  it("mounts each instance with its own props", async () => {
    const contact = define((props: { id: number; name: string }) => ({
      defaultValues: { name: props.name },
      onSubmit: async (values, ctx) => `${ctx.props.id}: ${values.name}`,
    }));
    const ada = mountForm({ definition: contact, engine }, { id: 1, name: "Ada" });
    const grace = mountForm({ definition: contact, engine }, { id: 2, name: "Grace" });
    ada.form.field("name").setValue("Edith");
    expect(await ada.form.submit()).toMatchObject({ result: "1: Edith" });
    expect(await grace.form.submit()).toMatchObject({ result: "2: Grace" });
  });
});

describe("custom definitions", () => {
  it("mounts declared fields with the instance's defaults", async () => {
    const address = { street: field(""), city: field("Oslo") };
    const contact = withFields(define)(({ street }: { street: string }) => ({
      fields: { name: field("Ada"), address },
      defaultValues: { address: { street } },
      onSubmit: (values) => values,
    }));
    const { form } = mountForm({ definition: contact, engine }, { street: "Main St" });
    form.field("name").setValue("Grace");
    expect(await form.submit()).toMatchObject({
      status: "succeeded",
      result: { name: "Grace", address: { street: "Main St", city: "Oslo" } },
    });
  });

  it("keeps a custom option on a form that also mounts", async () => {
    const contact = withSummary(define)((_props: { id: number }) => ({
      defaultValues: { name: "Ada" },
      onSubmit: (values) => values.name,
      summary: (values, { id }) => `${id}: ${values.name}`,
    }));
    expect(contact.resolve({ id: 1 }).summary({ name: "Grace" }, { id: 2 })).toBe("2: Grace");
    expect(await mountForm({ definition: contact, engine }, { id: 1 }).form.submit()).toMatchObject({ result: "Ada" });
  });

  it.each([
    ["fields first", withSummary(withFields(define))],
    ["fields last", withFields(withSummary(define))],
  ])("takes a custom option next to fields, %s", (_, defineContact) => {
    const contact = defineContact({ fields: { name: field("Ada") }, summary: (values) => values.name });
    const resolved = contact.resolve();
    expect(resolved.summary(resolved.defaultValues, undefined)).toBe("Ada");
    expect(mountForm({ definition: contact, engine }).form.get().values).toEqual({ name: "Ada" });
  });

  it("refuses a reserved option and one that is already there", () => {
    // @ts-expect-error onSubmit is reserved
    expect(() => configOption<Summary>("onSubmit")).toThrow('Option "onSubmit" is reserved.');
    // @ts-expect-error summary is already defined
    expect(() => withSummary(withSummary(define))).toThrow('Option "summary" is already defined.');
  });
});

it("still exports the pipe that chains validators", () => {
  expect(pipe).toBe(validatorPipe);
});
