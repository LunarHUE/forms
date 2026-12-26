import { For } from "solid-js";
import { beforeEach, expect, it, vi } from "vitest";
import { fieldTiming, type TimedHandle } from "../../../core/src/define/field-timing.js";
import { withTimedValidation } from "../../../core/src/define/with-validation.js";
import type { FieldsetOutput } from "../../../core/src/fields/fieldset.js";
import { schemaField } from "../../../core/src/fields/schema.js";
import { validateWith } from "../../../core/src/validation/dependencies.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import {
  createFieldPending,
  createFieldState,
  createForm,
  createRows,
  define,
  each,
  field,
  pipe,
  type RowFieldHandle,
  type StandardSchemaV1,
  withFields,
  withRows,
} from "../index.js";
import { get, mount, settle, typeText } from "./dom.js";
import { createEffect } from "./solid.js";

// `createForm` with timed checks. `withTimedValidation` isn't exported yet, so it comes from core's source.

/** One call of the asynchronous check, for the test to answer. It ignores its signal, like a request that can't be stopped. */
interface Call {
  readonly value: string;
  readonly signal: { readonly aborted: boolean } | undefined;
  readonly answer: (message?: string) => void;
}
const calls: Call[] = [];
const ask = validateAsync((value: string, { signal }) =>
  new Promise<{ message: string } | undefined>((resolve) => {
    calls.push({ value, signal, answer: (message) => { resolve(message ? { message } : undefined); } });
  }));
const amount: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (Number(value) > 0 ? { value: Number(value) } : { issues: [{ message: "Not a number" }] }),
  },
};
const same = validateWith(["password"], (confirm: string, { password }: { password: string }) =>
  confirm === password ? undefined : { message: "Differs" });

const fields = {
  total: schemaField(amount),
  code: field("", ask),
  password: field(""),
  confirm: field("", same),
  lines: each({ id: field(""), count: schemaField(amount, "1") }, { keyOf: ({ id }) => id }),
};
const sent = vi.fn<(output: FieldsetOutput<typeof fields>) => void>();
const order = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))((props: { readonly total: string }) => ({
  fields,
  defaultValues: { total: props.total, lines: [{ id: "pen", count: "2" }, { id: "ink", count: "3" }] },
  onSubmit: async (values) => {
    sent(values);
    return values.lines.reduce((sum, { count }) => sum + count, values.total);
  },
}));

const createOrder = () => createForm(order, { total: "10" });

beforeEach(() => {
  calls.length = 0;
  sent.mockClear();
});

const text = (errors: readonly { readonly message: string }[]) => errors.map(({ message }) => message).join();

function TextField(props: { readonly handle: TimedHandle<string> }) {
  const { handle } = props;
  const state = createFieldState(handle);
  const pending = createFieldPending(handle);
  return (
    <input
      name={handle.key}
      data-shown={`${state().touched ? "touched " : ""}${pending() ? "pending " : ""}${text(state().errors)}`.trim()}
      value={state().value}
      onInput={(event) => handle.setValue(event.currentTarget.value)}
      onBlur={() => handle.handleBlur()}
    />
  );
}

/** A row's input. Its blur goes to the array, which is checked as a whole. */
function Count(props: { readonly id: string; readonly handle: RowFieldHandle<string>; readonly onBlur: () => void }) {
  const state = createFieldState(props.handle);
  return (
    <input
      name={props.id}
      class="count"
      data-shown={text(state().errors)}
      value={state().value}
      onInput={(event) => props.handle.setValue(event.currentTarget.value)}
      onBlur={() => props.onBlur()}
    />
  );
}

function mountOrder() {
  let made: ReturnType<typeof createOrder> | undefined;
  /** What effects that read several fields, or a field and its pending state, saw. */
  const seen: string[] = [];
  const { host, dispose } = mount(() => {
    const form = createOrder();
    made = form;
    const rows = form.rows("lines");
    const list = createRows(rows);
    const [password, confirm, code] = [createFieldState(form.field("password")), createFieldState(form.field("confirm")), createFieldState(form.field("code"))];
    const pending = createFieldPending(form.field("code"));
    createEffect(() => `${password().value}/${confirm().value} ${text(confirm().errors)}`.trim(), (now) => void seen.push(now));
    createEffect(() => `${pending() ? "pending" : "idle"} ${text(code().errors)}`.trim(), (now) => void seen.push(now));
    return (
      <>
        <TextField handle={form.field("total")} />
        <TextField handle={form.field("code")} />
        <TextField handle={form.field("password")} />
        <TextField handle={form.field("confirm")} />
        <For each={list()}>
          {(row) => <Count id={rows.field(row, "id").get().value} handle={rows.field(row, "count")} onBlur={form.field("lines").handleBlur} />}
        </For>
      </>
    );
  });
  if (!made) throw new Error("No form is mounted.");
  const input = (name: string) => get(host, `[name=${name}]`);
  return {
    form: made,
    seen,
    unmount: dispose,
    shown: (...names: string[]) => names.map((name) => input(name).dataset["shown"]),
    order: () => [...host.querySelectorAll<HTMLInputElement>(".count")].map(({ name }) => name),
    async type(this: void, name: string, value: string) {
      typeText(input(name), value);
      await settle();
    },
    async blur(this: void, name: string) {
      input(name).dispatchEvent(new FocusEvent("blur"));
      await settle();
    },
  };
}

/** Answers every call so far that isn't answered, and lets the answers reach the page. */
async function answer(message?: string) {
  for (const call of calls) call.answer(message);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
}

it("first checks a field on its blur, then on its edits and those of what it reads", async () => {
  const { type, blur, shown, seen } = mountOrder();
  await type("total", "");
  expect(shown("total")).toEqual([""]);
  await blur("total");
  expect(shown("total")).toEqual(["touched Not a number"]);
  await type("total", "5");
  expect(shown("total")).toEqual(["touched"]);
  await blur("confirm");
  seen.length = 0;
  await type("password", "p");
  expect(shown("password", "confirm")).toEqual(["", "touched Differs"]);
  await type("password", "");
  // An effect never sees the edit without the error it makes in the other field.
  expect(seen).toEqual(["p/ Differs", "/"]);
});

it("shows a pending check until the answer to the last edit, and then its error at once", async () => {
  const { type, blur, shown, seen } = mountOrder();
  await blur("code");
  await type("code", "a");
  await type("code", "ab");
  expect(shown("code")).toEqual(["touched pending"]);
  calls[calls.length - 2]?.answer("Old");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
  expect(shown("code")).toEqual(["touched pending"]);
  seen.length = 0;
  await answer("Taken");
  expect([shown("code"), seen]).toEqual([["touched Taken"], ["idle Taken"]]);
});

it("checks rows and keeps their errors on them as they move", async () => {
  const { form, type, blur, shown, order: names } = mountOrder();
  await type("ink", "many");
  expect(shown("pen", "ink")).toEqual(["", ""]);
  await blur("ink");
  expect(shown("pen", "ink")).toEqual(["", "Not a number"]);
  const rows = form.rows("lines");
  const [pen] = rows.get().rows;
  if (!pen) throw new Error("No row.");
  rows.move(pen, 1);
  await settle();
  expect([names(), shown("pen", "ink")]).toEqual([["ink", "pen"], ["", "Not a number"]]);
  await type("ink", "4");
  expect(shown("pen", "ink")).toEqual(["", ""]);
});

it("validates some fields, and submits the output of all of them", async () => {
  const { form, type, shown } = mountOrder();
  await type("confirm", "x");
  expect(form.validate(["total", "lines"])).toEqual({
    status: "valid",
    output: { total: 10, lines: [{ id: "pen", count: 2 }, { id: "ink", count: 3 }] },
  });
  await settle();
  expect(shown("confirm")).toEqual([""]);
  await type("confirm", "");
  await type("pen", "7");
  const submitted = form.submit();
  await settle();
  expect(form.status().status).toBe("submitting");
  await answer();
  expect(await submitted).toMatchObject({ status: "succeeded", result: 20 });
  expect(sent.mock.calls).toEqual([[{ total: 10, code: "", password: "", confirm: "", lines: [{ id: "pen", count: 7 }, { id: "ink", count: 3 }] }]]);
  expect(form.get().values.lines).toEqual([{ id: "pen", count: "7" }, { id: "ink", count: "3" }]);
});

it("drops its pending checks for good when its owner is disposed", async () => {
  const { form, blur, unmount, seen } = mountOrder();
  await blur("code");
  expect(form.field("code").pending.get()).toBe(true);
  seen.length = 0;
  unmount();
  expect([form.field("code").pending.get(), calls[0]?.signal?.aborted]).toEqual([false, true]);
  await answer("Taken");
  form.field("code").handleBlur();
  form.field("code").setValue("b");
  expect([calls.length, form.get().errors, seen]).toEqual([1, {}, []]);
  expect(form.validate()).toEqual({ status: "cancelled" });
});

it("reads the pending state with its owner's subscription, and without one untracked", async () => {
  let live = 0;
  let form: ReturnType<typeof createOrder> | undefined;
  const { host, dispose } = mount(() => {
    form = createOrder();
    const { pending } = form.field("lines");
    const shown = createFieldPending({
      pending: {
        get: pending.get,
        subscribe(listener) {
          live++;
          const stop = pending.subscribe(listener);
          return () => {
            live--;
            stop();
          };
        },
      },
    });
    return <p>{shown() ? "checking" : "idle"}</p>;
  });
  if (!form) throw new Error("No form is mounted.");
  expect([host.textContent, live]).toEqual(["idle", 1]);
  const code = form.field("code");
  const pending = createFieldPending(code);
  expect(pending()).toBe(false);
  code.handleBlur();
  expect(pending()).toBe(true);
  await settle();
  // Another field's check.
  expect(host.textContent).toBe("idle");
  dispose();
  expect([pending(), live]).toEqual([false, 0]);
});
