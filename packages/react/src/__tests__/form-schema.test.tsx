import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { expect, it, vi } from "vitest";
import {
  define,
  field,
  fieldTiming,
  pipe,
  type StandardSchemaV1,
  type StateHandle,
  useFieldState,
  useForm,
  validate,
  withFields,
  merge,
  withSchema,
  withTimedValidation,
  withValidation,
} from "../index.js";

// `useForm` with one schema for the whole form, without `withRows`.

interface Account {
  password: string;
  again: string;
}
const account: StandardSchemaV1<Account, { secret: string }> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const { password, again } = value as Account;
      if (password !== again) return { issues: [{ message: "Different", path: ["again"] }] };
      return password === "root" ? { issues: [{ message: "Reserved" }] } : { value: { secret: password } };
    },
  },
};
const accepted = validate((value: string) => (value ? undefined : { message: "Missing" }));

function Input({ label, handle }: { readonly label: string; readonly handle: StateHandle<string> }) {
  const { value, errors } = useFieldState(handle);
  return <input aria-label={label} data-errors={errors.map(({ message }) => message).join()} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}
function FormErrors({ handle }: { readonly handle: StateHandle<undefined> }) {
  return <output aria-label="form">{useFieldState(handle).errors.map(({ message }) => message).join()}</output>;
}
const errors = (label: string) => screen.getByLabelText<HTMLInputElement>(label).dataset["errors"];
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it.each([
  ["withValidation", withValidation],
  ["withTimedValidation", withTimedValidation(fieldTiming())],
])("shows a refinement's errors and submits the output with %s", async (_name, step) => {
  const sent = vi.fn<(output: { secret: string; terms: string }, input: unknown) => void>();
  // Both steps make a form with these members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const signup = pipe(define, withFields, step as typeof withValidation, withSchema({ keysOf: () => ["name", "password", "again"] }))((props: { readonly password: string }) => ({
    fields: merge(account, { again: field(""), terms: field("", accepted) }),
    defaultValues: { password: props.password },
    onSubmit: (values, { input }) => sent(values, input),
  }));
  let submit: (() => Promise<void>) | undefined;
  function Signup() {
    const form = useForm(signup, { password: "root" });
    useEffect(() => {
      submit = async () => void (await form.submit());
    }, [form]);
    return (
      <>
        <Input label="password" handle={form.field("password")} />
        <Input label="again" handle={form.field("again")} />
        <Input label="terms" handle={form.field("terms")} />
        <FormErrors handle={form.field("")} />
      </>
    );
  }
  render(<Signup />);
  await act(async () => submit?.());
  expect([errors("password"), errors("again"), errors("terms")]).toEqual(["", "Different", "Missing"]);
  type("again", "root");
  type("terms", "yes");
  await act(async () => submit?.());
  expect([errors("again"), errors("terms"), screen.getByLabelText("form").textContent]).toEqual(["", "", "Reserved"]);
  type("password", "x");
  type("again", "x");
  await act(async () => submit?.());
  expect(screen.getByLabelText("form").textContent).toBe("");
  expect(sent.mock.calls).toEqual([[{ secret: "x", terms: "yes" }, { password: "x", again: "x", terms: "yes" }]]);
});
