import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  define,
  each,
  field,
  FormProvider,
  pipe,
  type StateHandle,
  Subscribe,
  type TextFieldView,
  textProps,
  useFieldState,
  useForm,
  useFormContext,
  useRows,
  useSelector,
  useTextRef,
  useWebSubmit,
  withFields,
  withRows,
  withUI,
} from "../index.js";

// The Compiler runs over this file and the adapter with `panicThreshold:
// "all_errors"`, so code that it bails out on fails the whole file.

const team = pipe(define, withFields, withRows)({
  fields: { name: field("Ada"), members: each({ id: field("") }, { keyOf: ({ id }) => id }) },
  defaultValues: { members: [{ id: "one" }, { id: "two" }] },
});

function NameInput({ handle }: { readonly handle: StateHandle<string> }) {
  const { value } = useFieldState(handle);
  return <input aria-label="name" ref={useTextRef(handle)} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Team() {
  const form = useForm(team);
  const { handleSubmit, submitProps } = useWebSubmit(form);
  const members = useRows(form.rows("members"));
  return (
    <form onSubmit={handleSubmit}>
      <NameInput handle={form.field("name")} />
      <p>{members.length} members</p>
      <button {...submitProps()}>Save</button>
    </form>
  );
}

function TextField({ field: text, label }: { readonly field: TextFieldView; readonly label: string }) {
  return <input {...textProps(text)} aria-label={label} />;
}
const contact = pipe(define, withFields, withUI({ fields: { TextField } }))({ fields: { name: field("Ada"), city: field("Oslo") } });

function Contact() {
  const form = useFormContext(contact);
  const size = useSelector(form, ({ values }) => values.name.length);
  return (
    <>
      <form.TextField name="name" label="name" />
      <form.Field name="city">{(city) => <input {...textProps(city)} aria-label="city" />}</form.Field>
      <Subscribe source={form} select={({ values }) => values.city}>{(city) => <p>{`${size} ${city}`}</p>}</Subscribe>
    </>
  );
}

function ContactPage() {
  const form = useForm(contact);
  return <FormProvider form={form}><Contact /></FormProvider>;
}

// The Compiler's output reads its memo cache as `$[n]`. Uncompiled code never does.
const compiled = /\$\[\d+\]/;

it("compiles the documented ways to bind a form", () => {
  for (const component of [NameInput, Team]) expect(String(component)).toMatch(compiled);
  render(<Team />);
  expect(screen.getByLabelText("name")).toHaveProperty("value", "Ada");
  expect(screen.getByText("2 members")).toBeTruthy();
});

it("compiles form.Field, withUI, the context and selections, which stay live", () => {
  for (const component of [TextField, Contact, ContactPage]) expect(String(component)).toMatch(compiled);
  render(<ContactPage />);
  fireEvent.change(screen.getByLabelText("name"), { target: { value: "Grace" } });
  fireEvent.change(screen.getByLabelText("city"), { target: { value: "Bergen" } });
  expect(screen.getByLabelText("name")).toHaveProperty("value", "Grace");
  expect(screen.getByLabelText("city")).toHaveProperty("value", "Bergen");
  expect(screen.getByText("5 Bergen")).toBeTruthy();
});

// `useFieldState`, `useFieldPending` and `FormProvider` make nothing that the Compiler could memoize.
it("compiles the adapter's hooks", () => {
  for (const hook of [useForm, useRows, useSelector, useTextRef, useWebSubmit, Subscribe]) expect(String(hook)).toMatch(compiled);
});
