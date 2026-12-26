/// <reference lib="dom" />
// `bun run typecheck` checks this file. Nothing runs it.
import { expectTypeOf } from "vitest";
import { createNativeForm } from "./fixtures/native/form.js";

const onSubmit = () => {};
interface Declared { name: string }

export function types(element: HTMLFormElement) {
  const form = createNativeForm(element, {
    defaultValues: { name: "", terms: false },
    onSubmit: (values) => expectTypeOf(values).toEqualTypeOf<Readonly<{ name: string; terms: boolean }>>(),
  });
  expectTypeOf(form.get().values).toEqualTypeOf<{ readonly name: string; readonly terms: boolean }>();
  form.setValue("name", "Ada");
  form.setErrors("terms", [{ message: "Accept the terms" }]);
  // @ts-expect-error The terms aren't a string.
  form.setValue("terms", "on");
  // @ts-expect-error No such field.
  form.setTouched("nmae");
  // @ts-expect-error There are no field handles.
  void form.field;

  createNativeForm<Declared>(element, { defaultValues: { name: "" }, onSubmit });
  // @ts-expect-error A control doesn't hold a number.
  createNativeForm(element, { defaultValues: { age: 3 }, onSubmit });
  // @ts-expect-error A control doesn't hold an object.
  createNativeForm(element, { defaultValues: { address: { city: "" } }, onSubmit });
  const role: { role: "admin" | "user" } = { role: "user" };
  // @ts-expect-error The markup could offer another role.
  createNativeForm(element, { defaultValues: role, onSubmit });
}
