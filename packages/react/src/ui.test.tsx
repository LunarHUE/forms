import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import {
  checkboxProps,
  type CheckboxFieldView,
  createFormUI,
  define,
  field,
  FormProvider,
  pipe,
  type SubmitStatus,
  type TextFieldView,
  textProps,
  useForm,
  useFormContext,
  useSubmitStatus,
  withFields,
  withHistory,
  withUI,
} from "./index.js";
import { settle } from "./__tests__/helpers.js";

function TextField({ field: text, label }: { readonly field: TextFieldView; readonly label: string }) {
  // Hooks work, since this is a component of its own.
  const [focused, setFocused] = useState(false);
  return <input {...textProps(text)} aria-label={label} data-focused={focused} onFocus={() => setFocused(true)} />;
}
function Check({ field: agree, label }: { readonly field: CheckboxFieldView; readonly label: string }) {
  return <input {...checkboxProps(agree)} aria-label={label} />;
}
interface Submits {
  submit(): Promise<unknown>;
  readonly status: { get(this: void): SubmitStatus<unknown, unknown>; subscribe(this: void, listener: () => void): () => void };
}
function Save({ form, children }: { readonly form: Submits; readonly children: string }) {
  const { status } = useSubmitStatus(form);
  return <button type="button" disabled={status === "submitting"} onClick={() => void form.submit()}>{children}</button>;
}
function Undo({ form }: { readonly form: { readonly history: { undo(): void } } }) {
  return <button type="button" onClick={() => form.history.undo()}>undo</button>;
}

const onSubmit = vi.fn<(values: object) => void>();
const contact = pipe(define, withFields, withUI(createFormUI({ fields: { TextField, Check }, components: { Save } })))({
  fields: { name: field("Ada"), city: field("Oslo"), agree: field(false) },
  onSubmit,
});
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

function Page() {
  const form = useForm(contact);
  return (
    <>
      <form.TextField name="name" label="name" />
      <form.TextField field={form.field("city")} label="city" />
      <form.Check name="agree" label="agree" />
      <form.Save>Save</form.Save>
    </>
  );
}

it("binds the components of a definition to the form", async () => {
  const { rerender } = render(<Page />);
  const element = input("name");
  fireEvent.focus(element);
  fireEvent.change(element, { target: { value: "Grace" } });
  fireEvent.change(input("city"), { target: { value: "Bergen" } });
  fireEvent.click(input("agree"));
  rerender(<Page />);
  // The same component, so it keeps its state.
  expect([input("name") === element, element.getAttribute("data-focused")]).toEqual([true, "true"]);
  fireEvent.click(screen.getByText("Save"));
  await act(settle);
  expect(onSubmit.mock.lastCall?.[0]).toEqual({ name: "Grace", city: "Bergen", agree: true });
});

it("keeps them on a form with features and in the context", () => {
  const undoable = withHistory()(contact);
  function Inner() {
    const form = useFormContext(undoable);
    return <><form.TextField name="name" label="name" /><button type="button" onClick={() => form.history.undo()}>undo</button></>;
  }
  function Outer() {
    return <FormProvider form={useForm(undoable)}><Inner /></FormProvider>;
  }
  render(<Outer />);
  fireEvent.change(input("name"), { target: { value: "Grace" } });
  fireEvent.click(screen.getByText("undo"));
  expect(input("name").value).toBe("Ada");
});

it("gives a component the feature it needs, whichever was added first", () => {
  const undo = withUI({ components: { Undo } });
  for (const definition of [undo(withHistory()(contact)), withHistory()(undo(contact))]) {
    function Undoable() {
      const form = useForm(definition);
      return <><form.TextField name="name" label="name" /><form.Undo /></>;
    }
    const { unmount } = render(<Undoable />);
    fireEvent.change(input("name"), { target: { value: "Grace" } });
    fireEvent.click(screen.getByText("undo"));
    expect(input("name").value).toBe("Ada");
    unmount();
  }
});

it("refuses a component with the name of a member of the form", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const clash = withUI({ components: { reset: Save } })(define({ defaultValues: { name: "" } }));
  function Clash() {
    useForm(clash);
    return null;
  }
  expect(() => render(<Clash />)).toThrow(/ui:name \(reset\)/);
  consoleError.mockRestore();
});
