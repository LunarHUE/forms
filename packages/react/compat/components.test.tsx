import { fireEvent } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { beforeEach, expect, it } from "vitest";
import {
  checkboxProps,
  createFormUI,
  define,
  field,
  FormProvider,
  type FormOf,
  pipe,
  Subscribe,
  type TextFieldView,
  textProps,
  useForm,
  useFormContext,
  useSelector,
  withFields,
  withUI,
} from "../src/index.js";
import { type Commits, useCommits } from "../src/__tests__/helpers.js";
import { act, render } from "./render.js";

const commits: Commits = new Map();
beforeEach(() => commits.clear());

function TextField({ field: text, label }: { readonly field: TextFieldView; readonly label: string }) {
  useCommits(commits, label);
  return <input {...textProps(text)} aria-label={label} />;
}

const profile = pipe(define, withFields, withUI(createFormUI({ fields: { TextField } })))({
  fields: { name: field("Ada"), city: field("Oslo"), bio: field("Math"), agree: field(false) },
});
const holder: { form?: FormOf<typeof profile> } = {};
const current = () => {
  if (holder.form === undefined) throw new Error("no form rendered");
  return holder.form;
};

function Below() {
  const form = useFormContext(profile);
  return (
    <>
      <form.TextField name="name" label="name" />
      <form.TextField field={form.field("city")} label="city" />
      <form.Field name="bio">{(bio) => <textarea {...textProps(bio)} aria-label="bio" />}</form.Field>
      <form.Field name="agree">{(agree) => <input {...checkboxProps(agree)} aria-label="agree" />}</form.Field>
      {/* React before 18 refuses a component that returns undefined. */}
      <form.Field name="name">{() => undefined}</form.Field>
    </>
  );
}

function Profile() {
  const form = useForm(profile);
  useEffect(() => {
    holder.form = form;
  });
  return <FormProvider form={form}><Below /></FormProvider>;
}

const control = (container: HTMLElement, label: string) => {
  const found = container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no control ${label}`);
  return found;
};

it("binds controls with form.Field and the components of withUI", async () => {
  const { container } = await render(<Profile />);
  const name = control(container, "name");
  commits.clear();
  await act(() => fireEvent.change(name, { target: { value: "Grace" } }));
  expect(Object.fromEntries(commits)).toEqual({ name: 1 });
  await act(() => fireEvent.change(control(container, "bio"), { target: { value: "Navy" } }));
  await act(() => fireEvent.click(control(container, "agree")));
  expect(current().get().values).toEqual({ name: "Grace", city: "Oslo", bio: "Navy", agree: true });
  await act(() => name.focus());
  await act(() => name.blur());
  expect(current().field("name").get().touched).toBe(true);
  await act(() => current().reset());
  expect(control(container, "name")).toBe(name);
  expect([name.value, control(container, "bio").value, control(container, "agree").checked]).toEqual(["Ada", "Math", false]);
});

it("selects with an inline selector, whose new objects don't loop", async () => {
  const form: { rerender?: () => void } = {};
  function Selected() {
    useCommits(commits, "selected");
    const made = useForm(profile);
    const [count, setCount] = useState(0);
    useEffect(() => {
      holder.form = made;
      form.rerender = () => setCount(count + 1);
    });
    const { size } = useSelector(made, ({ values }) => ({ size: values.name.length + count }));
    return (
      <>
        {`${size} `}
        <Subscribe source={made} select={({ values }) => [values.city]} equals={(a, b) => a[0] === b[0]}>{([city]) => city}</Subscribe>
        <Subscribe source={made} select={() => 1}>{() => undefined}</Subscribe>
      </>
    );
  }
  const { container } = await render(<Selected />);
  expect(container.textContent).toBe("3 Oslo");
  commits.clear();
  await act(() => current().field("name").setValue("Grace"));
  expect(container.textContent).toBe("5 Oslo");
  await act(() => form.rerender?.());
  expect(container.textContent).toBe("6 Oslo");
  await act(() => current().field("city").setValue("Bergen"));
  expect(container.textContent).toBe("6 Bergen");
  // The new city also makes the first selector return a new object.
  expect(commits.get("selected")).toBe(3);
});
