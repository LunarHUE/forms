import { fireEvent, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { define, field, fieldset, fieldTiming, type FormOf, FormProvider, type MountableDefinition, pipe, type PropsOf, type ResolveArgs, textProps, useForm, useFormContext, useSubmitStatus, withFields, withHistory, withSubmission, withTimedValidation } from "./index.js";

const contact = pipe(define, withFields)({ fields: { name: field("Ada"), city: field("Oslo") } });
const other = define({ defaultValues: { name: "Other" } });

function Name() {
  const form = useFormContext(contact);
  return <form.Field name="name">{(name) => <input {...textProps(name)} aria-label="name" />}</form.Field>;
}

function Closest() {
  const form = useFormContext();
  return <form.Field name="name">{({ value }) => <output>{String(value)}</output>}</form.Field>;
}

function Same({ form, onSame }: { readonly form: object; readonly onSame: (same: boolean) => void }) {
  const found = useFormContext();
  return <button type="button" onClick={() => onSame(found === form)}>same</button>;
}

it("gives the form to the components below, with and without its definition", () => {
  const same = vi.fn<(same: boolean) => void>();
  function Page() {
    const form = useForm(contact);
    return <FormProvider form={form}><Name /><Closest /><Same form={form} onSame={same} /></FormProvider>;
  }
  render(<Page />);
  fireEvent.change(screen.getByLabelText("name"), { target: { value: "Grace" } });
  expect(screen.getByRole("status").textContent).toBe("Grace");
  fireEvent.click(screen.getByText("same"));
  expect(same.mock.calls).toEqual([[true]]);
});

it("uses the closest provider and finds a form with features by its definition", () => {
  const undoable = withHistory()(contact);
  function City() {
    const form = useFormContext(undoable);
    return <button type="button" onClick={() => form.history.undo()}>{form.field("city").key}</button>;
  }
  function Page() {
    return <FormProvider form={useForm(other)}><FormProvider form={useForm(undoable)}><Closest /><City /></FormProvider></FormProvider>;
  }
  render(<Page />);
  expect([screen.getByRole("status").textContent, screen.getByText("city").tagName]).toEqual(["Ada", "BUTTON"]);
});

function Reset() {
  const form = useFormContext();
  const { status } = useSubmitStatus(form);
  return <button type="button" onClick={() => form.reset()}>{status}</button>;
}

/** The React Compiler refuses a hook call that spreads its arguments. */
function useAnyForm<D extends MountableDefinition>(definition: D, args: ResolveArgs<PropsOf<D>>): FormOf<D> {
  "use no memo";
  return useForm(definition, ...args);
}

function Provide<D extends MountableDefinition>({ definition, args, children }: {
  readonly definition: D;
  readonly args: ResolveArgs<PropsOf<D>>;
  readonly children: (form: FormOf<D>) => ReactNode;
}) {
  const form = useAnyForm(definition, args);
  return <FormProvider form={form}>{children(form)}<Reset /></FormProvider>;
}

it("mounts a definition in a generic component, whose status and reset work without its types", async () => {
  const post = pipe(define, withFields, withTimedValidation(fieldTiming()), withSubmission<{ action: "save" }>())({
    fields: { author: fieldset({ name: field("Ada") }) },
    onSubmit: (_values, { intent }) => intent.action,
  });
  render(
    <Provide definition={post} args={[]}>
      {(form) => (
        <>
          <form.Field field={form.field("author").field("name")}>{(name) => <input {...textProps(name)} aria-label="name" />}</form.Field>
          <button type="button" onClick={() => void form.submit({ action: "save" })}>save</button>
        </>
      )}
    </Provide>,
  );
  const input = screen.getByLabelText<HTMLInputElement>("name");
  fireEvent.change(input, { target: { value: "Grace" } });
  fireEvent.click(screen.getByText("save"));
  fireEvent.click(await screen.findByText("succeeded"));
  expect([input.value, screen.getByText("idle").tagName]).toEqual(["Ada", "BUTTON"]);
});

class Caught extends Component<{ readonly children: ReactNode }, { readonly message?: string }> {
  override state: { readonly message?: string } = {};
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message === undefined ? this.props.children : <output>{this.state.message}</output>;
  }
}

function OtherPage() {
  return <FormProvider form={useForm(other)}><Name /></FormProvider>;
}

it("throws without a provider, and for a form of another definition", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const { unmount } = render(<Caught><Closest /></Caught>);
  expect(screen.getByRole("status").textContent).toContain("context:missing");
  unmount();
  render(<Caught><OtherPage /></Caught>);
  expect(screen.getByRole("status").textContent).toContain("context:definition");
  consoleError.mockRestore();
});

function ServedPage() {
  return <FormProvider form={useForm(contact)}><Name /></FormProvider>;
}

it("renders on a server", () => {
  expect(renderToString(<ServedPage />)).toContain('value="Ada"');
});
