import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldTiming, type Timed, type TimedHandle } from "../../../core/src/define/field-timing.js";
import type { MountedForm } from "../../../core/src/define/headless.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { type FieldsetError, withOutput } from "../../../core/src/define/with-output.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { FieldsetInput, FieldsetOutput } from "../../../core/src/fields/fieldset.js";
import { schemaField } from "../../../core/src/fields/schema.js";
import type { StandardSchemaV1 } from "../../../core/src/standard-schema.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateWith } from "../../../core/src/validation/dependencies.js";
import { useFieldsForm, useFieldState, useSubmitStatus } from "./headless.js";
import { type Commits, settle, useCommits } from "./helpers.js";

// The timed checks of `mountFields`, through the adapter in test/headless.tsx.
// Testing Library renders everything here under StrictMode.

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
type SignupForm = Timed<Fields, MountedForm<FieldsetInput<Fields>, string, FieldsetError>>["form"];

const onSubmit = vi.fn<(values: FieldsetOutput<Fields>) => Promise<string>>();
const onNext = vi.fn<(output: { name: string; age: number }) => void>();
const commits: Commits = new Map();
const onForm = vi.fn<(form: SignupForm) => void>();

const signup = pipe(defineForm, withFields, withOutput)({ fields, onSubmit });
const timing = fieldTiming();

beforeEach(() => {
  required.mockReset().mockImplementation((value) => (value ? undefined : { message: "Required" }));
  onSubmit.mockReset().mockResolvedValue("saved");
  onNext.mockReset();
  commits.clear();
  onForm.mockReset();
});

function TextField({ handle }: { readonly handle: TimedHandle<string> }) {
  useCommits(commits, handle.key);
  const { value, touched, errors } = useFieldState(handle);
  return (
    <input
      aria-label={handle.key}
      data-errors={errors.map(({ message }) => message).join(", ")}
      data-touched={touched}
      value={value}
      onChange={(event) => handle.setValue(event.target.value)}
      onBlur={() => handle.handleBlur()}
    />
  );
}

function Signup() {
  const form = useFieldsForm({ definition: signup, engine: createSubmissionEngine, timing });
  const { status } = useSubmitStatus(form);
  useEffect(() => {
    onForm(form);
  }, [form]);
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
      <button type="button" onClick={() => void form.submit()}>submit</button>
      <output>{status}</output>
    </>
  );
}

const input = (name: string) => screen.getByLabelText(name);
const errors = () => ["name", "age", "password", "confirm"].map((name) => input(name).dataset["errors"]);
const status = () => screen.getByRole("status").textContent;
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByText(name));
    await settle();
  });
}

/** Counts the form's commits from here on. */
function countCommits() {
  const form = onForm.mock.lastCall?.[0];
  if (!form) throw new Error("The form is not mounted.");
  const listener = vi.fn<() => void>();
  form.subscribe(listener);
  commits.clear();
  return listener;
}

describe("correction after an invalid submit", () => {
  it("clears each error with its edit, then submits the output", async () => {
    render(<Signup />);
    type("confirm", "p");
    expect(errors()).toEqual(["", "", "", ""]);
    await click("submit");
    expect([status(), errors()]).toEqual(["invalid", ["Required", "No age", "", "Differs"]]);
    expect(onSubmit).not.toHaveBeenCalled();

    const notified = countCommits();
    type("name", "Ada");
    expect(input("name")).toHaveProperty("value", "Ada");
    expect(errors()).toEqual(["", "No age", "", "Differs"]);
    // The value and its check are one commit, and the other fields don't render.
    expect(notified).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(commits)).toEqual({ name: 1 });
    type("name", "");
    expect(errors()).toEqual(["Required", "No age", "", "Differs"]);

    type("name", "Grace");
    type("age", "36");
    type("password", "p");
    expect(errors()).toEqual(["", "", "", ""]);
    expect(onSubmit).not.toHaveBeenCalled();
    await click("submit");
    expect(status()).toBe("succeeded");
    expect(onSubmit.mock.calls.map(([values]) => values)).toEqual([{ name: "Grace", age: 36, password: "p", confirm: "p" }]);
  });
});

describe("blur", () => {
  it("first checks its own field, and edits check from then on", () => {
    render(<Signup />);
    type("name", "a");
    type("name", "");
    expect(errors()).toEqual(["", "", "", ""]);
    expect(required).not.toHaveBeenCalled();
    const notified = countCommits();
    fireEvent.blur(input("name"));
    expect(required).toHaveBeenCalledTimes(1);
    expect(input("name").dataset["touched"]).toBe("true");
    expect(input("age").dataset["touched"]).toBe("false");
    expect(errors()).toEqual(["Required", "", "", ""]);
    expect(notified).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(commits)).toEqual({ name: 1 });
    type("name", "b");
    expect(errors()).toEqual(["", "", "", ""]);
    type("name", "");
    expect(errors()).toEqual(["Required", "", "", ""]);
  });
});

describe("dependencies", () => {
  it("checks a field again when one it reads is edited, once it had its first check", () => {
    render(<Signup />);
    type("password", "p");
    expect(errors()).toEqual(["", "", "", ""]);
    type("confirm", "p");
    fireEvent.blur(input("confirm"));
    expect(errors()).toEqual(["", "", "", ""]);

    const notified = countCommits();
    type("password", "q");
    expect(errors()).toEqual(["", "", "", "Differs"]);
    expect(notified).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(commits)).toEqual({ password: 1, confirm: 1 });
    type("password", "p");
    expect(errors()).toEqual(["", "", "", ""]);
  });
});

describe("scoped validation", () => {
  it("shows only its scope's errors and passes on the typed output without submitting", async () => {
    render(<Signup />);
    type("confirm", "p");
    await click("next");
    expect(errors()).toEqual(["Required", "No age", "", ""]);
    expect(onNext).not.toHaveBeenCalled();

    // It was the first check of the fields in scope, and of no others.
    type("name", "Ada");
    type("age", "36");
    type("confirm", "q");
    expect(errors()).toEqual(["", "", "", ""]);
    await click("next");
    expect(onNext.mock.calls).toEqual([[{ name: "Ada", age: 36 }]]);
    expect([status(), errors()]).toEqual(["idle", ["", "", "", ""]]);
    expect(onSubmit).not.toHaveBeenCalled();

    await click("submit");
    expect([status(), errors()]).toEqual(["invalid", ["", "", "", "Differs"]]);
  });
});
