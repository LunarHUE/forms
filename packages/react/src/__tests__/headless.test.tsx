import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, type ReactNode, Suspense, use, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { type HeadlessForm, mountForm, type MountFormOptions } from "../../../core/src/define/headless.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { StateHandle } from "../../../core/src/internal/field-handle.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateFields } from "../../../core/src/validation/run.js";
import { useFieldState, useHeadlessForm, useSubmitStatus } from "./headless.js";
import { type Commits, settle, useCommits } from "./helpers.js";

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
/** The email each run of `checkEmail` saw. */
const checked: string[] = [];

beforeEach(() => {
  saves.length = 0;
  commits.clear();
  forms.length = 0;
  checked.length = 0;
});

const contact = defineForm(({ name }: { readonly name: string }) => ({
  defaultValues: { name, email: "" },
  onSubmit: (values) =>
    new Promise<string>((done, fail) => {
      saves.push({ values, done, fail });
    }),
}));

const fields = {
  email: field(
    "",
    validate((value: string) => {
      checked.push(value);
      return value ? undefined : { message: "Required" };
    }),
  ),
};
const checkEmail: MountFormOptions<Values, { readonly name: string }, string>["validate"] = (form) => validateFields(form, fields);

interface FieldProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

function Field({ handle, label }: FieldProps) {
  useCommits(commits, label);
  const { value, dirty, touched, errors } = useFieldState(handle);
  return (
    <input
      aria-label={label}
      data-dirty={dirty}
      data-errors={errors.map(({ message }) => message).join(", ")}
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

interface ContactProps {
  readonly name: string;
  readonly id?: string;
  readonly check?: typeof checkEmail;
}

function Contact({ name, id: prefix, check }: ContactProps) {
  const id = prefix ?? "";
  const form = useHeadlessForm({ definition: contact, engine: createSubmissionEngine, validate: check }, { name });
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

/** Hides its children in an `Activity`, which keeps their state, where `Toggle` unmounts them. */
function Hideable({ children }: { readonly children: ReactNode }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown(!shown)}>
        hide or show
      </button>
      <Activity mode={shown ? "visible" : "hidden"}>{children}</Activity>
    </>
  );
}

function Text({ text }: { readonly text: Promise<string> }) {
  return <p>{use(text)}</p>;
}

/** Shows `text` next to its children on a click. A fallback replaces both until it resolves. */
function Loader({ text, children }: { readonly text: Promise<string>; readonly children: ReactNode }) {
  const [loading, setLoading] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setLoading(true)}>
        load
      </button>
      <Suspense fallback={<p>loading</p>}>
        {children}
        {loading && <Text text={text} />}
      </Suspense>
    </>
  );
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
const errors = (label: string) => input(label).dataset["errors"];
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

/** Wraps a handle to count its live subscriptions. */
function countSubscriptions(source: StateHandle<string>) {
  let live = 0;
  const handle: StateHandle<string> = {
    ...source,
    subscribe(listener) {
      live++;
      const stop = source.subscribe(listener);
      return () => {
        live--;
        stop();
      };
    },
  };
  return { handle, live: () => live };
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

describe("validation", () => {
  it("shows the issue instead of saving, then saves the corrected values", async () => {
    render(<Contact name="Ada" check={checkEmail} />);
    commits.clear();
    await submit();
    expect(status()).toBe("invalid");
    expect(errors("email")).toBe("Required");
    expect(errors("name")).toBe("");
    expect(saves).toEqual([]);
    expect(new Set(commits.keys())).toEqual(new Set(["email", "status"]));

    type("name", "Grace");
    type("email", "grace@example.com");
    await submit();
    expect(status()).toBe("submitting");
    expect(errors("email")).toBe("");
    expect(saves.map(({ values }) => values)).toEqual([{ name: "Grace", email: "grace@example.com" }]);
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
    expect(checked).toEqual(["", "grace@example.com"]);
  });

  it("keeps the issues of two forms apart", async () => {
    render(
      <>
        <Contact name="Ada" id="first " check={checkEmail} />
        <Contact name="Bo" id="second " check={checkEmail} />
      </>,
    );
    await submit("first form");
    expect([errors("first email"), status("first status")]).toEqual(["Required", "invalid"]);
    expect([errors("second email"), status("second status")]).toEqual(["", "idle"]);

    type("second email", "bo@example.com");
    await submit("second form");
    expect(saves.map(({ values }) => values)).toEqual([{ name: "Bo", email: "bo@example.com" }]);
    expect([errors("first email"), status("first status")]).toEqual(["Required", "invalid"]);
  });

  it("blocks a child's mount effect that submits twice in StrictMode, then saves the correction", async () => {
    const results: Promise<{ readonly status: string }>[] = [];
    const options = { definition: contact, engine: createSubmissionEngine, validate: checkEmail };
    function AutoSubmit({ form }: { readonly form: ContactForm }) {
      useEffect(() => {
        results.push(form.submit());
      }, [form]);
      return <Field handle={form.field("email")} label="email" />;
    }
    function Page() {
      const form = useHeadlessForm(options, { name: "Ada" });
      return (
        <>
          <AutoSubmit form={form} />
          <button type="button" onClick={() => void form.submit()}>
            save
          </button>
        </>
      );
    }
    render(<Page />);
    await act(settle);
    // The unmount in between cancelled the first submission. Its issue was replaced, not repeated.
    expect((await Promise.all(results)).map((result) => result.status)).toEqual(["cancelled", "invalid"]);
    expect(errors("email")).toBe("Required");
    expect(saves).toEqual([]);

    type("email", "ada@example.com");
    click("save");
    await act(settle);
    expect(saves.map(({ values }) => values.email)).toEqual(["ada@example.com"]);
    expect(errors("email")).toBe("");
  });

  it("keeps the issues while an Activity hides the form, and checks nothing until it is shown", async () => {
    render(<Hideable><Contact name="Ada" check={checkEmail} /></Hideable>);
    await submit();
    click("hide or show");
    expect(await current().submit()).toMatchObject({ status: "cancelled" });
    expect(checked).toEqual([""]);

    click("hide or show");
    expect(errors("email")).toBe("Required");
    type("email", "ada@example.com");
    await submit();
    expect(saves.map(({ values }) => values.email)).toEqual(["ada@example.com"]);
    expect(errors("email")).toBe("");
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
  it("keeps the form through StrictMode's extra unmount", async () => {
    render(<Contact name="Ada" />);
    expect(forms).toHaveLength(1);
    await submit();
    expect(saves).toHaveLength(1);
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
  });

  it("keeps what a child's mount effect writes and submits in StrictMode", async () => {
    const results: Promise<{ readonly status: string }>[] = [];
    function Prefill({ form }: { readonly form: ContactForm }) {
      useEffect(() => {
        form.field("email").setValue(`${form.field("email").get().value}x`);
        results.push(form.submit());
      }, [form]);
      return <Field handle={form.field("email")} label="email" />;
    }
    const options = { definition: contact, engine: createSubmissionEngine };
    function Page() {
      return <Prefill form={useHeadlessForm(options, { name: "Ada" })} />;
    }
    render(<Page />);
    await act(settle);
    // The effect ran twice on one form. The unmount in between cancelled its first submission.
    expect(input("email").value).toBe("xx");
    expect(saves.map(({ values }) => values.email)).toEqual(["xx"]);
    saves[0]?.done("saved");
    expect((await Promise.all(results)).map((result) => result.status)).toEqual(["cancelled", "succeeded"]);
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

  it("keeps the form and its edits while an Activity hides it", async () => {
    render(<Hideable><Contact name="Ada" /></Hideable>);
    const form = current();
    type("name", "Grace");
    fireEvent.blur(input("name"));
    for (let round = 0; round < 2; round++) {
      click("hide or show");
      expect(form.get()).toMatchObject({ values: { name: "Grace" }, dirty: { name: true }, touched: { name: true } });
      click("hide or show");
      expect(input("name").value).toBe("Grace");
      expect(input("name").dataset).toMatchObject({ dirty: "true", touched: "true" });
    }
    expect(forms).toEqual([form]);
    type("email", "grace@example.com");
    await submit();
    expect(saves.map(({ values }) => values)).toEqual([{ name: "Grace", email: "grace@example.com" }]);
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
    click("reset");
    expect(input("name").value).toBe("Ada");
  });

  it("cancels the pending submission on hide and refuses others until it is shown", async () => {
    render(<Hideable><Contact name="Ada" /></Hideable>);
    const form = current();
    type("name", "Grace");
    await submit();
    const pending = form.submit();
    // A listener that submits as soon as the hide cancels is refused too.
    let retry: Promise<unknown> | undefined;
    const stop = form.status.subscribe(() => { retry ??= form.submit(); });
    click("hide or show");
    stop();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(await pending).toEqual({ status: "cancelled", intent: undefined });
    expect(await retry).toEqual({ status: "cancelled", intent: undefined });
    expect(await form.submit()).toEqual({ status: "cancelled", intent: undefined });
    expect(saves).toHaveLength(1);

    click("hide or show");
    expect(status()).toBe("idle");
    await submit();
    expect(status()).toBe("submitting");
    // The first save ends during the second, whose status it must not change.
    saves[0]?.done("late");
    await act(settle);
    expect(status()).toBe("submitting");
    saves[1]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
    expect(saves[1]?.values.name).toBe("Grace");
  });

  it("starts a new form after an unmount while hidden", async () => {
    render(<Toggle><Hideable><Contact name="Ada" /></Hideable></Toggle>);
    const form = current();
    type("name", "Grace");
    click("hide or show");
    click("toggle");
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    click("toggle");
    expect(current()).not.toBe(form);
    expect(input("name").value).toBe("Ada");
    expect(saves).toEqual([]);
  });

  it("keeps the pending submission while a Suspense fallback is shown", async () => {
    let load!: (text: string) => void;
    const text = new Promise<string>((done) => { load = done; });
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    // No StrictMode here. It runs the effects of revealed content twice in
    // development, which cancels the submission like any other unmount.
    act(() => root.render(<Loader text={text}><Contact name="Ada" /></Loader>));
    type("name", "Grace");
    await submit();
    // Awaited, because React warns when a component suspends in a synchronous `act`.
    await act(async () => {
      click("load");
      await settle();
    });
    expect(screen.getByText("loading")).toBeTruthy();
    expect(current().status.get()).toEqual({ status: "submitting" });
    await act(async () => {
      load("loaded");
      await settle();
    });
    expect(screen.getByText("loaded")).toBeTruthy();
    saves[0]?.done("saved");
    await act(settle);
    expect(status()).toBe("succeeded: saved");
    expect(input("name").value).toBe("Grace");
    act(() => root.unmount());
    container.remove();
  });

  it("drops a field's subscription while hidden and shows what was written meanwhile", () => {
    const { form } = mountForm({ definition: contact, engine: createSubmissionEngine }, { name: "Ada" });
    const { handle, live } = countSubscriptions(form.field("name"));
    render(<Hideable><Field handle={handle} label="name" /></Hideable>);
    expect(live()).toBe(1);
    click("hide or show");
    expect(live()).toBe(0);
    act(() => form.field("name").setValue("Grace"));
    click("hide or show");
    expect(live()).toBe(1);
    expect(input("name").value).toBe("Grace");
  });

  it("drops a field's subscription on unmount and leaves the form alone", () => {
    const { form, dispose } = mountForm({ definition: contact, engine: createSubmissionEngine }, { name: "Ada" });
    const { handle, live } = countSubscriptions(form.field("name"));
    render(<Toggle><Field handle={handle} label="name" /></Toggle>);
    expect(live()).toBe(1);
    type("name", "Grace");
    click("toggle");
    expect(live()).toBe(0);
    click("toggle");
    expect(live()).toBe(1);
    expect(input("name").value).toBe("Grace");
    dispose();
  });
});
