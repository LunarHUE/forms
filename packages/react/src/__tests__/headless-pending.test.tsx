import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldTiming, type TimedHandle } from "../../../core/src/define/field-timing.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { field } from "../../../core/src/fields/field.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { useFieldPending } from "../index.js";
import { useFieldsForm, useFieldState } from "./headless.js";
import { type Commits, settle, useCommits } from "./helpers.js";

// The pending state of timed checks, through `useFieldPending` and the adapter in test/headless.tsx.

const answers: (() => void)[] = [];
const ask = validateAsync((_value: string) =>
  new Promise<undefined>((resolve) => { answers.push(() => { resolve(undefined); }); }));
const definition = pipe(defineForm, withFields, withOutput)({ fields: { name: field("", ask), email: field("", ask) } });
const timing = fieldTiming({ on: "input" });
const commits: Commits = new Map();

beforeEach(() => {
  answers.length = 0;
  commits.clear();
});

function TextField({ handle }: { readonly handle: TimedHandle<string> }) {
  useCommits(commits, handle.key);
  const { value } = useFieldState(handle);
  return <input aria-label={handle.key} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Spinner({ handle }: { readonly handle: TimedHandle<string> }) {
  useCommits(commits, `${handle.key} spinner`);
  return <span data-testid={handle.key}>{useFieldPending(handle) ? "checking" : ""}</span>;
}

function Signup() {
  useCommits(commits, "form");
  const form = useFieldsForm({ definition, engine: createSubmissionEngine, timing });
  return (["name", "email"] as const).map((name) => (
    <div key={name}>
      <TextField handle={form.field(name)} />
      <Spinner handle={form.field(name)} />
    </div>
  ));
}

const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const shown = () => ["name", "email"].map((name) => screen.getByTestId(name).textContent);

it("renders only what shows the pending field", async () => {
  render(<Signup />);
  expect(shown()).toEqual(["", ""]);
  commits.clear();

  type("name", "a");
  expect(shown()).toEqual(["checking", ""]);
  expect(Object.fromEntries(commits)).toEqual({ name: 1, "name spinner": 1 });
  // It is still pending, so its spinner has nothing to render.
  type("name", "ab");
  expect(shown()).toEqual(["checking", ""]);
  expect(Object.fromEntries(commits)).toEqual({ name: 2, "name spinner": 1 });

  await act(async () => {
    for (const answer of answers) answer();
    await settle();
  });
  expect(shown()).toEqual(["", ""]);
  expect(Object.fromEntries(commits)).toEqual({ name: 2, "name spinner": 2 });
});
