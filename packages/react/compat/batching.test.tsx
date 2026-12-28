import { useLayoutEffect } from "react";
import { expect, it } from "vitest";
import { define, type HeadlessForm, useFieldState, useForm } from "../src/index.js";
import { modern, render } from "./render.js";

const profile = define({ defaultValues: { name: "" } });
const holder: { form?: HeadlessForm<{ name: string }, undefined> } = {};
const shown: string[] = [];

/** Reads the field twice, so one write wakes two of its listeners. */
function Both() {
  const form = useForm(profile);
  const { value } = useFieldState(form.field("name"));
  const { dirty } = useFieldState(form.field("name"));
  const text = `${value}:${dirty}`;
  useLayoutEffect(() => {
    holder.form = form;
    shown.push(text);
  });
  return <p>{text}</p>;
}

// React 16 and 17 batch only inside their own event handlers and `act`. A
// write from anywhere else renders at once, inside the form's listener.
it.runIf(!modern)("renders an unbatched write once, consistent and at once", async () => {
  const { container } = await render(<Both />);
  shown.length = 0;
  holder.form?.field("name").setValue("Ada");
  expect(container.textContent).toBe("Ada:true");
  expect(shown).toEqual(["Ada:true"]);
});
