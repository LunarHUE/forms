import { act } from "@testing-library/react";
import { type ReactNode, Suspense, use, useEffect } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows } from "../../../core/src/define/field-rows.js";
import { fieldTiming, type TimedHandle } from "../../../core/src/define/field-timing.js";
import type { HeadlessForm } from "../../../core/src/define/headless.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { feature } from "../../../core/src/features/feature.js";
import { each } from "../../../core/src/fields/each.js";
import { field } from "../../../core/src/fields/field.js";
import type { StateHandle } from "../../../core/src/internal/field-handle.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { useFieldPending, useFieldsForm, useFieldState, useHeadlessForm } from "./headless.js";
import { type Commits, useCommits } from "./helpers.js";

// What the adapter in test/headless.tsx keeps of a new form to hydrate with,
// and that it makes no handle for it. No StrictMode, so that renders count.

/** The key of each handle that core was asked for, on any form. */
const asked = vi.hoisted((): string[] => []);
vi.mock("../../../core/src/internal/field-handle.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../../core/src/internal/field-handle.js")>();
  const createFieldHandles: typeof original.createFieldHandles = (form) => {
    const handles = original.createFieldHandles(form);
    return (key) => {
      asked.push(key);
      return handles(key);
    };
  };
  return { ...original, createFieldHandles };
});

interface Profile {
  name: string;
  email: string;
  nickname?: string;
}

const engine = createSubmissionEngine;
const start: Profile = { name: "Ada", email: "ada@lab" };
const profile = defineForm({ defaultValues: start });
const commits: Commits = new Map();
const recoverable = vi.fn<(error: unknown) => void>();
const consoleError = vi.spyOn(console, "error");
let container: HTMLElement;
let root: Root | undefined;
/** Set by a test to hold back the hydration of what is in a `Late`. */
let held: Promise<void> | undefined;

beforeEach(() => {
  asked.length = 0;
  commits.clear();
  recoverable.mockReset();
  consoleError.mockReset().mockImplementation(() => {});
  held = undefined;
  container = document.body.appendChild(document.createElement("div"));
});

/** Shows `content` as the server rendered it, then hydrates it with what is in a boundary held back. Returns what lets that hydrate too. */
async function hydrateHeld(content: ReactNode) {
  container.innerHTML = renderToString(content);
  asked.length = 0;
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
  const form = useHeadlessForm({ definition: profile, engine });
  useEffect(() => {
    current = form;
  }, [form]);
  return <Suspense fallback={null}><Fields form={form} /></Suspense>;
}

it("hydrates untouched fields and an absent optional one with their first state, and makes no handle before", async () => {
  const release = await hydrateHeld(<ProfilePage />);
  expect(asked).toEqual([]);
  // Neither write asks for a handle.
  act(() => current?.reset({ values: { ...start, name: "Grace", nickname: "Ace" } }));
  expect(asked).toEqual([]);
  expect(shown()).toEqual(["Ada", "ada@lab", "none"]);

  await release();
  expectNoMismatch();
  expect(new Set(asked)).toEqual(new Set(["name", "email", "nickname"]));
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
const define = pipe(defineForm, withFields, withOutput);
const tags = each({ label: field("") }, { keyOf: ({ label }) => label });
const signup = define({ fields: { name: field("Ada", ask), email: field("", ask), tags } });

function Bare() {
  useHeadlessForm({ definition: profile, engine });
  useFieldsForm({ definition: signup, engine, rows: fieldRows(), timing: fieldTiming() });
  return null;
}

it("asks for no handle that nothing uses, with rows and timed checks too", async () => {
  await hydrateHeld(<Bare />);
  expect(asked).toEqual([]);
});

/** Writes to a field while the form is made, which starts its check. */
const prefill = feature({
  name: "prefill",
  setup: (_context, name: Pick<TimedHandle<string>, "setValue">) => {
    name.setValue("Grace");
    return {};
  },
});
let edit: ((email: string) => void) | undefined;

function Pending({ handle }: { readonly handle: TimedHandle<string> }) {
  return <li>{`${handle.key} ${useFieldPending(handle) ? "checking" : "idle"}`}</li>;
}

function Checks({ field: handleOf }: { readonly field: (key: "name" | "email") => TimedHandle<string> }) {
  if (held) use(held);
  return <ul><Pending handle={handleOf("name")} /><Pending handle={handleOf("email")} /></ul>;
}

function SignupPage() {
  const form = useFieldsForm({
    definition: signup,
    engine,
    timing: fieldTiming({ on: "input" }),
    features: (plan, given) => pipe(plan, prefill(given.field("name"))),
  });
  useEffect(() => {
    edit = form.field("email").setValue;
  }, [form]);
  return <Suspense fallback={null}><Checks field={form.field} /></Suspense>;
}

it("hydrates with the checks that were pending on the server, and then shows the newer ones", async () => {
  const release = await hydrateHeld(<SignupPage />);
  expect(shown()).toEqual(["name checking", "email idle"]);
  act(() => edit?.("ada@lab"));
  await release();
  expectNoMismatch();
  expect(shown()).toEqual(["name checking", "email checking"]);
});
