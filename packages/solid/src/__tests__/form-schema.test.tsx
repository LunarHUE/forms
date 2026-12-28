import { expect, it, vi } from "vitest";
import {
  createFieldState,
  createForm,
  define,
  field,
  pipe,
  type StandardSchemaV1,
  type StateHandle,
  withFields,
  fieldTiming,
  validate,
  merge,
  withSchema,
  withTimedValidation,
  withValidation,
} from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";

// `createForm` with one schema for the whole form, without `withRows`.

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

function Input(props: { readonly name: string; readonly handle: StateHandle<string> }) {
  const state = createFieldState(props.handle);
  const messages = () => state().errors.map(({ message }) => message).join();
  return <input name={props.name} data-errors={messages()} value={state().value} onInput={(event) => props.handle.setValue(event.currentTarget.value)} />;
}
function FormErrors(props: { readonly handle: StateHandle<undefined> }) {
  const state = createFieldState(props.handle);
  return <output>{state().errors.map(({ message }) => message).join()}</output>;
}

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
    const form = createForm(signup, { password: "root" });
    submit = async () => {
      await form.submit();
      await settle();
    };
    return (
      <>
        <Input name="password" handle={form.field("password")} />
        <Input name="again" handle={form.field("again")} />
        <Input name="terms" handle={form.field("terms")} />
        <FormErrors handle={form.field("")} />
      </>
    );
  }
  const { host } = mount(() => <Signup />);
  const input = (name: string) => get(host, `[name=${name}]`);
  const type = async (name: string, value: string) => {
    typeText(input(name), value);
    await settle();
  };
  const errors = (name: string) => input(name).dataset["errors"];
  const formErrors = () => getAs(host, "output", HTMLOutputElement).textContent;
  await submit?.();
  expect([errors("password"), errors("again"), errors("terms")]).toEqual(["", "Different", "Missing"]);
  await type("again", "root");
  await type("terms", "yes");
  await submit?.();
  expect([errors("again"), errors("terms"), formErrors()]).toEqual(["", "", "Reserved"]);
  await type("password", "x");
  await type("again", "x");
  await submit?.();
  expect(formErrors()).toBe("");
  expect(sent.mock.calls).toEqual([[{ secret: "x", terms: "yes" }, { password: "x", again: "x", terms: "yes" }]]);
});
