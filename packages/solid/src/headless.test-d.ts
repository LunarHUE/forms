import type { Accessor } from "solid-js";
import { expectTypeOf, it } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import type { SubmitStatus } from "../../core/src/define/headless.js";
import type { FieldState } from "../../core/src/internal/field-handle.js";
import { createSubmissionEngine, type Settlement } from "../../core/src/submission/engine.js";
import { createHeadlessForm, createSource } from "./tests/headless-form.js";

const engine = createSubmissionEngine;

const contact = defineForm(({ name }: { name: string }) => ({
  defaultValues: { name, age: 36 },
  onSubmit: async (values) => values.name.length,
}));

it("infers the fields, status and result from the definition", () => {
  const form = createHeadlessForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(createSource(form.field("name"))).toEqualTypeOf<Accessor<FieldState<string>>>();
  expectTypeOf(createSource(form.field("age"))().value).toEqualTypeOf<number>();
  expectTypeOf(form.status).toEqualTypeOf<Accessor<SubmitStatus<number>>>();
  expectTypeOf(form.submit()).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
  form.reset({ values: { name: "", age: 1 } });
  // @ts-expect-error No such field.
  form.field("nmae");
  // @ts-expect-error The age is a number.
  form.field("age").setValue("37");
  // @ts-expect-error The age is missing.
  form.reset({ values: { name: "" } });
});

it("takes the definition's props", () => {
  expectTypeOf(createHeadlessForm({ definition: contact, engine }, { name: "Ada" }).get().values.name).toEqualTypeOf<string>();
  // @ts-expect-error The props are required.
  createHeadlessForm({ definition: contact, engine });
  // @ts-expect-error The name is a string.
  createHeadlessForm({ definition: contact, engine }, { name: 1 });
});
