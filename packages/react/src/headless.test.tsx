import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useEffect, useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { defineForm } from "../../core/src/define/definition.js";
import { type HeadlessForm, mountForm } from "../../core/src/define/headless.js";
import type { StateHandle } from "../../core/src/internal/field-handle.js";
import { createSubmissionEngine } from "../../core/src/submission/engine.js";
import { useFieldState, useHeadlessForm, useSubmitStatus } from "./test/headless.js";
import { type Commits, settle, useCommits } from "./test/helpers.js";

// The React side of the 0.3 form, through the adapter in test/headless.tsx.
// Testing Library renders everything here under StrictMode.

interface Values {
  name: string;
  email: string;
}
type ContactForm = HeadlessForm<Values, string>;

/** The submissions that reached `onSubmit`, each settled by hand. */
const saves: { readonly values: Values; readonly done: (result: string) => void; readonly fail: (error: unknown) => void }[] = [];
const commits: Commits = new Map();
/** Each form a `Contact` committed, in order. */
const forms: ContactForm[] = [];

beforeEach(() => {
  saves.length = 0;
  commits.clear();
  forms.length = 0;
});

const contact = defineForm(({ name }: { readonly name: string }) => ({
  defaultValues: { name, email: "" },
  onSubmit: (values) =>
    new Promise<string>((done, fail) => {
      saves.push({ values, done, fail });
    }),
}));

interface FieldProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

function Field({ handle, label }: FieldProps) {
  useCommits(commits, label);
  const { value, dirty, touched } = useFieldState(handle);
  return (
    <input
      aria-label={label}
      data-dirty={dirty}
      data-touched={touched}
      value={value}
      onChange={(event) => handle.setValue(event.target.value)}
      onBlur={() => handle.setTouched()}
    />
  );
}

function Status({ form, label }: { readonly form: ContactForm; readonly label: string }) {
  useCommits(commits, label);
  const state = useSubmitStatus(form);
  return <output aria-label={label}>{state.status === "succeeded" ? `succeeded: ${state.result}` : state.status}</output>;
}

function Contact({ name, id: prefix }: { readonly name: string; readonly id?: string }) {
  const id = prefix ?? "";
  const form = useHeadlessForm({ definition: contact, engine: createSubmissionEngine }, { name });
  useCommits(commits, `${id}form`);
  useEffect(() => {
    if (forms[forms.length - 1] !== form) forms.push(form);
  }, [form]);
  return (
    <form
      aria-label={`${id}form`}
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <Field handle={form.field("name")} label={`${id}name`} />
      <Field handle={form.field("email")} label={`${id}email`} />
      <Status form={form} label={`${id}status`} />
      <button type="button" onClick={() => form.reset()}>
        {`${id}reset`}
      </button>
    </form>
  );
}

function Toggle({ children }: { readonly children: ReactNode }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown(!shown)}>
        toggle
      </button>
      {shown && children}
    </>
  );
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
const status = (label = "status") => screen.getByLabelText(label).textContent;
const click = (name: string) => fireEvent.click(screen.getByText(name));

/** Submits the form and waits until `onSubmit` has run. */
async function submit(label = "form") {
  fireEvent.submit(screen.getByLabelText(label));
  await act(settle);
}

/** The form that is on screen. */
function current(): ContactForm {
  const form = forms[forms.length - 1];
  if (!form) throw new Error("No form is mounted.");
  return form;
}

describe("fields", () => {
  it("shows an edit and rerenders only that field", () => {
    render(<Contact name="Ada" />);
    expect(input("name").value).toBe("Ada");
    commits.clear();
    type("name", "Grace");
    expect(input("name").value).toBe("Grace");
    expect(input("name").dataset["dirty"]).toBe("true");
    expect(current().get().values).toEqual({ name: "Grace", email: "" });
    expect([...commits]).toEqual([["name", 1]]);

    fireEvent.blur(input("email"));
    expect(input("email").dataset["touched"]).toBe("true");
    expect([...commits]).toEqual([["name", 1], ["email", 1]]);
  });

  it("commits several writes in one render, and none that roll back", () => {
    render(<Contact name="Ada" />);
    commits.clear();
    const form = current();
    act(() =>
      form.run(() => {
        form.field("name").setValue("Grace");
        form.field("name").setTouched();
        form.field("email").setValue("grace@example.com");
      }),
    );
    expect(input("email").value).toBe("grace@example.com");
    expect(Object.fromEntries(commits)).toEqual({ name: 1, email: 1 });
    expect(() =>
      act(() =>
        form.run(() => {
          form.field("name").setValue("lost");
          throw new Error("stop");
        }),
      ),
    ).toThrow("stop");
    expect(input("name").value).toBe("Grace");
    expect(Object.fromEntries(commits)).toEqual({ name: 1, email: 1 });
  });
});

describe("submission", () => {
  it("shows each status without rerendering the fields", async () => {
    render(<Contact name="Ada" />);
    type("email", "ada@example.com");
    expect(status()).toBe("idle");
    commits.clear();
    await submit();
    expect(status()).toBe("submitting");
    await submit();
    expect(saves.map(({ values }) => values)).toEqual([{ name: "Ada", email: "ada@example.com" }]);
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
    expect([...commits.keys()]).toEqual(["status"]);
  });

  it("shows a failure and can retry", async () => {
    render(<Contact name="Ada" />);
    await submit();
    saves[0]?.fail(new Error("offline"));
    await act(settle);
    expect(status()).toBe("failed");
    await submit();
    saves[1]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
  });
});

it("resets the fields and cancels the pending submission", async () => {
  render(<Contact name="Ada" />);
  type("name", "Grace");
  fireEvent.blur(input("name"));
  await submit();
  click("reset");
  expect(input("name").value).toBe("Ada");
  expect(input("name").dataset).toMatchObject({ dirty: "false", touched: "false" });
  expect(status()).toBe("idle");
  saves[0]?.done("late");
  await act(settle);
  expect(status()).toBe("idle");
  await submit();
  expect(saves[1]?.values.name).toBe("Ada");
});

it("keeps two forms of one definition apart", async () => {
  render(
    <>
      <Contact name="Ada" id="first " />
      <Contact name="Bo" id="second " />
    </>,
  );
  commits.clear();
  type("first name", "Grace");
  await submit("first form");
  expect(input("second name").value).toBe("Bo");
  expect(status("first status")).toBe("submitting");
  expect(status("second status")).toBe("idle");
  expect([...commits.keys()].filter((name) => name.startsWith("second"))).toEqual([]);
  click("second reset");
  expect(input("first name").value).toBe("Grace");
  expect(status("first status")).toBe("submitting");
});

describe("lifecycle", () => {
  it("replaces the form that StrictMode's extra unmount disposed", async () => {
    render(<Contact name="Ada" />);
    expect(forms).toHaveLength(2);
    expect(await forms[0]?.submit()).toMatchObject({ status: "cancelled" });
    expect(saves).toEqual([]);
    await submit();
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
  });

  it("reads the props on the first render only", () => {
    const { rerender } = render(<Contact name="Ada" />);
    const form = current();
    rerender(<Contact name="Bo" />);
    expect(current()).toBe(form);
    expect(input("name").value).toBe("Ada");
    click("reset");
    expect(input("name").value).toBe("Ada");
  });

  it("starts a new form after unmount and remount", async () => {
    render(<Toggle><Contact name="Ada" /></Toggle>);
    type("name", "Grace");
    await submit();
    click("toggle");
    expect(screen.queryByLabelText("name")).toBeNull();
    click("toggle");
    expect(input("name").value).toBe("Ada");
    expect(status()).toBe("idle");
    saves[0]?.done("late");
    await act(settle);
    expect(status()).toBe("idle");
    await submit();
    saves[1]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
  });

  it("cancels the pending submission on unmount", async () => {
    const { unmount } = render(<Contact name="Ada" />);
    await submit();
    const form = current();
    // Joins the pending submission, so this is the promise the submit event started.
    const pending = form.submit();
    unmount();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(await pending).toEqual({ status: "cancelled", intent: undefined });
    saves[0]?.done("late");
    await settle();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(saves).toHaveLength(1);
  });

  it("drops a field's subscription on unmount and leaves the form alone", () => {
    const { form, dispose } = mountForm({ definition: contact, engine: createSubmissionEngine }, { name: "Ada" });
    const name = form.field("name");
    let live = 0;
    const counted: StateHandle<string> = {
      ...name,
      subscribe(listener) {
        live++;
        const stop = name.subscribe(listener);
        return () => {
          live--;
          stop();
        };
      },
    };
    render(<Toggle><Field handle={counted} label="name" /></Toggle>);
    expect(live).toBe(1);
    type("name", "Grace");
    click("toggle");
    expect(live).toBe(0);
    click("toggle");
    expect(live).toBe(1);
    expect(input("name").value).toBe("Grace");
    dispose();
  });
});
