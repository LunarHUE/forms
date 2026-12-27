import { act } from "@testing-library/react";
import { type ReactNode, Suspense, use, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  define,
  field,
  fieldTiming,
  type HeadlessForm,
  pipe,
  type StateHandle,
  type TimedHandle,
  useFieldPending,
  useFieldState,
  useForm,
  validateAsync,
  withFeature,
  withFields,
  withTimedValidation,
} from "../index.js";
import { type Commits, useCommits } from "./helpers.js";

// What `useForm` and its hooks keep of a new form to hydrate with. No StrictMode, so that renders count.

interface Profile {
  name: string;
  email: string;
  nickname?: string;
}

const start: Profile = { name: "Ada", email: "ada@lab" };
const profile = define({ defaultValues: start });
const commits: Commits = new Map();
const recoverable = vi.fn<(error: unknown) => void>();
const consoleError = vi.spyOn(console, "error");
let container: HTMLElement;
let root: Root | undefined;
/** Set by a test to hold back the hydration of what is in a `Late`. */
let held: Promise<void> | undefined;

beforeEach(() => {
  commits.clear();
  recoverable.mockReset();
  consoleError.mockReset().mockImplementation(() => {});
  held = undefined;
  container = document.body.appendChild(document.createElement("div"));
});

/** Shows `content` as the server rendered it, then hydrates it with what is in a boundary held back. Returns what lets that hydrate too. */
async function hydrateHeld(content: ReactNode) {
  container.innerHTML = renderToString(content);
  let resolve: (() => void) | undefined;
  held = new Promise((done) => { resolve = done; });
  await act(async () => { root = hydrateRoot(container, content, { onRecoverableError: recoverable }); });
  return () => act(async () => { resolve?.(); });
}

const shown = () => [...container.querySelectorAll("li")].map(({ textContent }) => textContent);

function expectNoMismatch() {
  expect(consoleError).not.toHaveBeenCalled();
  expect(recoverable).not.toHaveBeenCalled();
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  expectNoMismatch();
});

interface ShowProps<T> {
  readonly handle: StateHandle<T>;
}

function Show<T extends string | undefined>({ handle }: ShowProps<T>) {
  useCommits(commits, handle.key);
  const { value, dirty, touched, errors } = useFieldState(handle);
  const flags = [dirty && "dirty", touched && "touched", ...errors.map(({ message }) => message)].filter(Boolean);
  return <li>{[value ?? "none", ...flags].join(" ")}</li>;
}

let current: HeadlessForm<Profile, undefined> | undefined;

/** Asks for its handles only once it hydrates. */
function Fields({ form }: { readonly form: HeadlessForm<Profile, undefined> }) {
  if (held) use(held);
  return (
    <ul>
      <Show handle={form.field("name")} />
      <Show handle={form.field("email")} />
      <Show handle={form.field("nickname")} />
    </ul>
  );
}

function ProfilePage() {
  const form = useForm(profile);
  useEffect(() => {
    current = form;
  }, [form]);
  return <Suspense fallback={null}><Fields form={form} /></Suspense>;
}

it("hydrates untouched fields and an absent optional one with their first state", async () => {
  const release = await hydrateHeld(<ProfilePage />);
  act(() => current?.reset({ values: { ...start, name: "Grace", nickname: "Ace" } }));
  expect(shown()).toEqual(["Ada", "ada@lab", "none"]);

  await release();
  expectNoMismatch();
  expect(shown()).toEqual(["Grace", "ada@lab", "Ace"]);
  // The email is as it was, so it doesn't render again.
  expect(Object.fromEntries(commits)).toEqual({ name: 2, email: 1, nickname: 2 });
});

it("hydrates with the first flags and errors of fields that were edited before", async () => {
  const release = await hydrateHeld(<ProfilePage />);
  act(() => {
    current?.field("nickname").setValue("Ace");
    current?.field("email").setTouched();
    current?.field("email").setErrors({ message: "Taken" });
  });
  await release();
  expectNoMismatch();
  expect(shown()).toEqual(["Ada", "ada@lab touched Taken", "Ace dirty"]);
  expect(Object.fromEntries(commits)).toEqual({ name: 1, email: 2, nickname: 2 });
});

const ask = validateAsync((_value: string) => new Promise<undefined>(() => {}));
/** Its feature writes to a field while the form is made, which starts the field's check, on the server too. */
const signup = withFeature(
  pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("Ada", ask), email: field("", ask) } }),
  "prefill",
  (form) => { form.field("name").setValue("Grace"); },
);
let edit: ((email: string) => void) | undefined;

function Pending({ handle }: { readonly handle: TimedHandle<string> }) {
  return <li>{`${handle.key} ${useFieldPending(handle) ? "checking" : "idle"}`}</li>;
}

function Checks({ field: handleOf }: { readonly field: (key: "name" | "email") => TimedHandle<string> }) {
  if (held) use(held);
  return <ul><Pending handle={handleOf("name")} /><Pending handle={handleOf("email")} /></ul>;
}

function SignupPage() {
  const form = useForm(signup);
  useEffect(() => {
    edit = form.field("email").setValue;
  }, [form]);
  return <Suspense fallback={null}><Checks field={form.field} /></Suspense>;
}

it("hydrates as idle even when a check started on the server, and then shows the pending ones", async () => {
  const release = await hydrateHeld(<SignupPage />);
  expect(shown()).toEqual(["name idle", "email idle"]);
  act(() => edit?.("ada@lab"));
  await release();
  expectNoMismatch();
  expect(shown()).toEqual(["name checking", "email checking"]);
});
