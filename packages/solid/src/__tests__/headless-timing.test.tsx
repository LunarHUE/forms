import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldTiming, type Timed, type TimedHandle } from "../../../core/src/define/field-timing.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput, type FieldsetError } from "../../../core/src/define/with-output.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { FieldsetInput, FieldsetOutput } from "../../../core/src/fields/fieldset.js";
import { schemaField } from "../../../core/src/fields/schema.js";
import type { StandardSchemaV1 } from "../../../core/src/standard-schema.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateWith } from "../../../core/src/validation/dependencies.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createFieldsForm, createSource, type SolidForm } from "./headless-form.js";
import { createEffect } from "./solid.js";

// The timed checks of `mountFields`, through the adapter in headless-form.ts.

const ageSchema: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (value === "" ? { issues: [{ message: "No age" }] } : { value: Number(value) }),
  },
};
const required = vi.fn<(value: string) => { message: string } | undefined>();
const fields = {
  name: field("", validate((value: string) => required(value))),
  age: schemaField(ageSchema, ""),
  password: field(""),
  confirm: field(
    "",
    validateWith(["password"], (confirm: string, { password }: { password: string }) =>
      confirm === password ? undefined : { message: "Differs" },
    ),
  ),
};
type Fields = typeof fields;
type SignupForm = Timed<Fields, { readonly form: SolidForm<FieldsetInput<Fields>, string, FieldsetError> }>["form"];

const onSubmit = vi.fn<(values: FieldsetOutput<Fields>) => Promise<string>>();
const onNext = vi.fn<(output: { name: string; age: number }) => void>();
const signup = pipe(defineForm, withFields, withOutput)({ fields, onSubmit });
const timing = fieldTiming();

beforeEach(() => {
  required.mockReset().mockImplementation((value) => (value ? undefined : { message: "Required" }));
  onSubmit.mockReset().mockResolvedValue("saved");
  onNext.mockReset();
});

function TextField(props: { readonly handle: TimedHandle<string> }) {
  const state = createSource(props.handle);
  return (
    <>
      <input
        name={props.handle.key}
        value={state().value}
        onInput={(event) => props.handle.setValue(event.currentTarget.value)}
        onBlur={() => props.handle.handleBlur()}
      />
      <span class={props.handle.key}>{`${state().touched ? "touched " : ""}${state().errors.map(({ message }) => message).join(", ")}`}</span>
    </>
  );
}

function mountSignup() {
  let made: SignupForm | undefined;
  /** What an effect that reads two fields saw. */
  const seen: string[] = [];
  const { host, dispose } = mount(() => {
    const form = createFieldsForm({ definition: signup, engine: createSubmissionEngine, timing });
    made = form;
    const password = createSource(form.field("password"));
    const confirm = createSource(form.field("confirm"));
    createEffect(
      () => `${password().value}/${confirm().value} ${confirm().errors.map(({ message }) => message).join()}`.trim(),
      (text) => void seen.push(text),
    );
    const next = async () => {
      const result = await form.validate(["name", "age"]);
      if (result.status === "valid") onNext(result.output);
    };
    return (
      <>
        <TextField handle={form.field("name")} />
        <TextField handle={form.field("age")} />
        <TextField handle={form.field("password")} />
        <TextField handle={form.field("confirm")} />
        <button type="button" onClick={() => void next()}>next</button>
        <output>{form.status().status}</output>
      </>
    );
  });
  if (!made) throw new Error("The form was not created.");
  const form = made;
  return {
    form,
    seen,
    dispose,
    value: (name: string) => get(host, `[name=${name}]`).value,
    /** Each field's flag and errors. */
    shown: () => ["name", "age", "password", "confirm"].map((name) => getAs(host, `.${name}`, HTMLElement).textContent),
    status: () => getAs(host, "output", HTMLElement).textContent,
    async type(this: void, name: string, value: string) {
      typeText(get(host, `[name=${name}]`), value);
      await settle();
    },
    async blur(this: void, name: string) {
      get(host, `[name=${name}]`).dispatchEvent(new FocusEvent("blur"));
      await settle();
    },
    /** Clicks the button that validates the first two fields. */
    async next(this: void) {
      getAs(host, "button", HTMLButtonElement).click();
      await settle();
    },
    async submit(this: void) {
      const result = await form.submit();
      await settle();
      return result.status;
    },
  };
}

const clean = ["", "", "", ""];

describe("correction after an invalid submit", () => {
  it("clears each error with its edit, then submits the output", async () => {
    const { form, type, value, shown, status, submit } = mountSignup();
    await type("confirm", "p");
    expect(shown()).toEqual(clean);
    expect(await submit()).toBe("invalid");
    expect([status(), shown()]).toEqual(["invalid", ["Required", "No age", "", "Differs"]]);
    expect(onSubmit).not.toHaveBeenCalled();

    const notified = vi.fn<() => void>();
    form.subscribe(notified);
    await type("name", "Ada");
    expect(value("name")).toBe("Ada");
    expect(shown()).toEqual(["", "No age", "", "Differs"]);
    expect(notified).toHaveBeenCalledTimes(1);
    await type("name", "");
    expect(shown()).toEqual(["Required", "No age", "", "Differs"]);

    await type("name", "Grace");
    await type("age", "36");
    await type("password", "p");
    expect(shown()).toEqual(clean);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(await submit()).toBe("succeeded");
    expect(status()).toBe("succeeded");
    expect(onSubmit.mock.calls.map(([values]) => values)).toEqual([{ name: "Grace", age: 36, password: "p", confirm: "p" }]);
  });
});

describe("blur", () => {
  it("first checks its own field, and edits check from then on", async () => {
    const { form, type, blur, shown } = mountSignup();
    await type("name", "a");
    await type("name", "");
    expect(shown()).toEqual(clean);
    expect(required).not.toHaveBeenCalled();
    const notified = vi.fn<() => void>();
    form.subscribe(notified);
    await blur("name");
    expect(shown()).toEqual(["touched Required", "", "", ""]);
    expect(notified).toHaveBeenCalledTimes(1);
    await type("name", "b");
    expect(shown()).toEqual(["touched ", "", "", ""]);
    await type("name", "");
    expect(shown()).toEqual(["touched Required", "", "", ""]);
  });
});

describe("dependencies", () => {
  it("checks a field again when one it reads is edited, and shows effects both at once", async () => {
    const { type, blur, shown, seen } = mountSignup();
    await type("password", "p");
    expect(shown()).toEqual(clean);
    await type("confirm", "p");
    await blur("confirm");
    expect(shown()).toEqual(["", "", "", "touched "]);

    seen.length = 0;
    await type("password", "q");
    expect(shown()).toEqual(["", "", "", "touched Differs"]);
    await type("password", "p");
    expect(shown()).toEqual(["", "", "", "touched "]);
    expect(seen).toEqual(["q/p Differs", "p/p"]);
  });
});

describe("scoped validation", () => {
  it("shows only its scope's errors and passes on the typed output without submitting", async () => {
    const { type, next, shown, status, submit } = mountSignup();
    await type("confirm", "p");
    await next();
    expect(shown()).toEqual(["Required", "No age", "", ""]);
    expect(onNext).not.toHaveBeenCalled();

    // It was the first check of the fields in scope, and of no others.
    await type("name", "Ada");
    await type("age", "36");
    await type("confirm", "q");
    expect(shown()).toEqual(clean);
    await next();
    expect(onNext.mock.calls).toEqual([[{ name: "Ada", age: 36 }]]);
    expect([status(), shown()]).toEqual(["idle", clean]);
    expect(onSubmit).not.toHaveBeenCalled();

    expect(await submit()).toBe("invalid");
    expect([status(), shown()]).toEqual(["invalid", ["", "", "", "Differs"]]);
  });
});

it("checks nothing after the component unmounts", async () => {
  const { form, dispose, submit } = mountSignup();
  await submit();
  dispose();
  required.mockClear();
  form.field("name").setValue("Ada");
  form.field("name").handleBlur();
  expect(form.validate()).toEqual({ status: "cancelled" });
  expect(required).not.toHaveBeenCalled();
});
