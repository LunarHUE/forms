import { fireEvent } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { expect, it } from "vitest";
import {
  define,
  field,
  type HeadlessForm,
  pipe,
  type StateHandle,
  useFieldState,
  useForm,
  useWebSubmit,
  validate,
  withFields,
  withValidation,
} from "../src/index.js";
import { settle } from "../src/__tests__/helpers.js";
import { act, render } from "./render.js";

const required = validate((value: string) => (value === "" ? { message: "required" } : undefined));
const saved: unknown[] = [];
const account = pipe(define, withFields, withValidation)({
  fields: { name: field("", required), email: field("", required) },
  onSubmit: (values) => {
    saved.push(values);
    return "ok";
  },
});

function Text({ handle }: { readonly handle: StateHandle<string> }) {
  const { value, errors } = useFieldState(handle);
  return <input aria-label={handle.key} aria-invalid={errors.length > 0} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Account() {
  const form = useForm(account);
  const { handleSubmit, submitProps } = useWebSubmit(form);
  return (
    <form onSubmit={handleSubmit}>
      <Text handle={form.field("name")} />
      <Text handle={form.field("email")} />
      <button {...submitProps()}>Save</button>
    </form>
  );
}

const input = (container: HTMLElement, name: string): HTMLInputElement => {
  const found = container.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`);
  if (found === null) throw new Error(`no input ${name}`);
  return found;
};

const save = (container: HTMLElement) =>
  act(async () => {
    fireEvent.click(container.querySelector("button") ?? container);
    await settle();
  });

it("shows the errors of an invalid submit and calls onSubmit when valid", async () => {
  saved.length = 0;
  const { container } = await render(<Account />);
  await act(() => fireEvent.change(input(container, "email"), { target: { value: "ada@example.com" } }));
  await save(container);
  expect(input(container, "name").getAttribute("aria-invalid")).toBe("true");
  expect(input(container, "email").getAttribute("aria-invalid")).toBe("false");
  expect(saved).toEqual([]);

  await act(() => fireEvent.change(input(container, "name"), { target: { value: "Ada" } }));
  await save(container);
  expect(saved).toEqual([{ name: "Ada", email: "ada@example.com" }]);
  expect(input(container, "name").getAttribute("aria-invalid")).toBe("false");
});

it("submits with the arguments of the button that was used", async () => {
  const calls: string[] = [];
  function Post() {
    const [form] = useState(() => ({ submit: async (action: string) => { calls.push(action); } }));
    const { handleSubmit, submitProps } = useWebSubmit(form, { fallback: "enter" });
    return (
      <form onSubmit={handleSubmit}>
        <button {...submitProps("draft")}>Save</button>
      </form>
    );
  }
  const { container } = await render(<Post />);
  await save(container);
  await act(() => fireEvent.submit(container.querySelector("form") ?? container));
  expect(calls).toEqual(["draft", "enter"]);
});

it("cancels the pending submission on unmount and refuses later ones", async () => {
  const signals: { readonly aborted: boolean }[] = [];
  const slow = define({
    defaultValues: { name: "" },
    onSubmit: (_values, { signal }) => {
      signals.push(signal);
      return new Promise<void>(() => {});
    },
  });
  const holder: { form?: HeadlessForm<{ name: string }, void> } = {};
  function Slow() {
    const form = useForm(slow);
    useEffect(() => {
      holder.form = form;
    });
    return null;
  }
  const { unmount } = await render(<Slow />);
  const pending = holder.form?.submit();
  await act(settle);
  expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
  await unmount();
  expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await holder.form?.submit()).toMatchObject({ status: "cancelled" });
  expect(signals).toHaveLength(1);
});
