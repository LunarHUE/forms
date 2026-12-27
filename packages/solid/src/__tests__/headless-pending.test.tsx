import { beforeEach, expect, it } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldTiming, type TimedHandle } from "../../../core/src/define/field-timing.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { field } from "../../../core/src/fields/field.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { createFieldPending } from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createFieldsForm, createSource } from "./headless-form.js";
import { createEffect } from "./solid.js";

// The pending state of timed checks, through `createFieldPending` and the adapter in headless-form.ts.

const answers: (() => void)[] = [];
const ask = validateAsync((_value: string) =>
  new Promise<{ message: string }>((resolve) => { answers.push(() => { resolve({ message: "Taken" }); }); }));
const definition = pipe(defineForm, withFields, withOutput)({ fields: { name: field("", ask), email: field("", ask) } });
const timing = fieldTiming({ on: "input" });
/** What an effect that reads only a field's pending state saw. */
const spins: string[] = [];
/** What an effect that also reads its errors saw. */
const seen: string[] = [];

beforeEach(() => {
  answers.length = 0;
  spins.length = 0;
  seen.length = 0;
});

function TextField(props: { readonly handle: TimedHandle<string> }) {
  const { handle } = props;
  const state = createSource(handle);
  const pending = createFieldPending(handle);
  createEffect(pending, (now) => void spins.push(`${handle.key} ${String(now)}`));
  createEffect(
    () => `${handle.key} ${pending() ? "checking" : "idle"} ${state().errors.map(({ message }) => message).join()}`.trim(),
    (text) => void seen.push(text),
  );
  return (
    <>
      <input name={handle.key} value={state().value} onInput={(event) => handle.setValue(event.currentTarget.value)} />
      <span class={handle.key}>{pending() ? "checking" : ""}</span>
    </>
  );
}

function mountSignup() {
  const { host, dispose } = mount(() => {
    const form = createFieldsForm({ definition, engine: createSubmissionEngine, timing });
    return (
      <>
        <TextField handle={form.field("name")} />
        <TextField handle={form.field("email")} />
      </>
    );
  });
  return {
    dispose,
    shown: () => ["name", "email"].map((name) => getAs(host, `.${name}`, HTMLElement).textContent),
    async type(this: void, name: string, value: string) {
      typeText(get(host, `[name=${name}]`), value);
      await settle();
    },
  };
}

/** Answers every check and lets the answers reach the form. */
async function answerAll() {
  for (const answer of answers) answer();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
}

it("follows its own field, and ends together with the errors", async () => {
  const { type, shown } = mountSignup();
  expect(shown()).toEqual(["", ""]);
  spins.length = 0;
  await type("name", "a");
  expect(shown()).toEqual(["checking", ""]);
  await type("name", "ab");
  expect(shown()).toEqual(["checking", ""]);
  // It was pending all along, so the second edit didn't run the effect.
  expect(spins).toEqual(["name true"]);
  seen.length = 0;
  await answerAll();
  expect(shown()).toEqual(["", ""]);
  expect(spins).toEqual(["name true", "name false"]);
  expect(seen).toEqual(["name idle Taken"]);
});

it("stops when the component unmounts", async () => {
  const { type, dispose } = mountSignup();
  await type("name", "a");
  expect(seen).toContain("name checking");
  spins.length = 0;
  seen.length = 0;
  dispose();
  await answerAll();
  expect([spins, seen]).toEqual([[], []]);
});
