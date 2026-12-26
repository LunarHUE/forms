import { expectTypeOf, test } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import type { SubmitStatus } from "../../core/src/define/headless.js";
import type { StateHandle } from "../../core/src/internal/field-handle.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import { useFieldState, useHeadlessForm, useSubmitStatus } from "./test/headless.js";

const engine = createSubmissionEngine;
const contact = defineForm(({ name }: { readonly name: string }) => ({
  defaultValues: { name, age: 1 },
  onSubmit: (values) => Promise.resolve(values.age),
}));
const plain = defineForm({ defaultValues: { name: "" } });

function TextField({ handle }: { readonly handle: StateHandle<string> }) {
  return <p>{useFieldState(handle).value}</p>;
}

function Contact() {
  const form = useHeadlessForm({ definition: contact, engine }, { name: "Ada" });
  expectTypeOf(useFieldState(form.field("name")).value).toEqualTypeOf<string>();
  expectTypeOf(useFieldState(form.field("age")).value).toEqualTypeOf<number>();
  expectTypeOf(useSubmitStatus(form)).toEqualTypeOf<SubmitStatus<number>>();
  // @ts-expect-error The form has no such field.
  form.field("missing");
  // @ts-expect-error The field holds a number.
  form.field("age").setValue("2");
  // @ts-expect-error A text field needs a string field.
  return <TextField handle={form.field("age")} />;
}

function Plain() {
  useHeadlessForm({ definition: plain, engine });
  // @ts-expect-error The definition needs its props.
  useHeadlessForm({ definition: contact, engine });
  // @ts-expect-error The definition takes no props.
  useHeadlessForm({ definition: plain, engine }, { name: "Ada" });
  return null;
}

test("components keep a definition's types and props", () => {
  expectTypeOf(Contact).toBeFunction();
  expectTypeOf(Plain).toBeFunction();
});
