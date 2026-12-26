import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, useEffect } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fieldTiming, type TimedHandle } from "../../core/src/define/field-timing.js";
import { withTimedValidation } from "../../core/src/define/with-validation.js";
import type { FieldsetOutput } from "../../core/src/fields/fieldset.js";
import { schemaField } from "../../core/src/fields/schema.js";
import { validateWith } from "../../core/src/validation/dependencies.js";
import { validateAsync } from "../../core/src/validation/validate-async.js";
import {
  define,
  each,
  field,
  pipe,
  type RowFieldHandle,
  type StandardSchemaV1,
  useFieldState,
  useForm,
  useRows,
  withFields,
  withRows,
} from "./index.js";
import { useFieldPending } from "./test/headless.js";
import { settle } from "./test/helpers.js";

// `useForm` with timed checks. `withTimedValidation` isn't exported yet, so it comes from core's source.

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

const useOrder = () => useForm(order, { total: "10" });
type OrderForm = ReturnType<typeof useOrder>;
let current: OrderForm | undefined;

beforeEach(() => {
  calls.length = 0;
  sent.mockClear();
  current = undefined;
});

const text = (errors: readonly { readonly message: string }[]) => errors.map(({ message }) => message).join();

function TextField({ handle }: { readonly handle: TimedHandle<string> }) {
  const { value, touched, errors } = useFieldState(handle);
  const pending = useFieldPending(handle);
  return (
    <input
      aria-label={handle.key}
      data-shown={`${touched ? "touched " : ""}${pending ? "pending " : ""}${text(errors)}`.trim()}
      value={value}
      onChange={(event) => handle.setValue(event.target.value)}
      onBlur={() => handle.handleBlur()}
    />
  );
}

/** A row's input. Its blur goes to the array, which is checked as a whole. */
function Count({ id, handle, onBlur }: { readonly id: string; readonly handle: RowFieldHandle<string>; readonly onBlur: () => void }) {
  const { value, errors } = useFieldState(handle);
  return <input aria-label={id} data-shown={text(errors)} value={value} onChange={(event) => handle.setValue(event.target.value)} onBlur={onBlur} />;
}

function Order() {
  const form = useOrder();
  const rows = form.rows("lines");
  useEffect(() => {
    current = form;
  }, [form]);
  return (
    <>
      {(["total", "code", "password", "confirm"] as const).map((name) => <TextField key={name} handle={form.field(name)} />)}
      {useRows(rows).map((row) => (
        <Count key={row.id} id={rows.field(row, "id").get().value} handle={rows.field(row, "count")} onBlur={form.field("lines").handleBlur} />
      ))}
    </>
  );
}

const page = (mode: "visible" | "hidden") => <Activity mode={mode}><Order /></Activity>;
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });
const blur = (label: string) => fireEvent.blur(input(label));
const shown = (...labels: string[]) => labels.map((label) => input(label).dataset["shown"]);

/** Answers every call so far that isn't answered, and renders what comes of it. */
const answer = (message?: string) => act(async () => {
  for (const call of calls) call.answer(message);
  await settle();
});

// Testing Library renders under StrictMode here, so every form was disconnected and connected once.
function mounted(): OrderForm {
  if (!current) throw new Error("No form is mounted.");
  return current;
}

it("first checks a field on its blur, then on its edits and those of what it reads", () => {
  render(<Order />);
  type("total", "");
  expect(shown("total")).toEqual([""]);
  blur("total");
  expect(shown("total")).toEqual(["touched Not a number"]);
  type("total", "5");
  expect(shown("total")).toEqual(["touched"]);
  blur("confirm");
  type("password", "p");
  expect(shown("password", "confirm")).toEqual(["", "touched Differs"]);
});

it("shows a pending check until the answer to the last edit", async () => {
  render(<Order />);
  blur("code");
  type("code", "a");
  type("code", "ab");
  expect(shown("code")).toEqual(["touched pending"]);
  calls[calls.length - 2]?.answer("Old");
  await act(settle);
  expect(shown("code")).toEqual(["touched pending"]);
  await answer("Taken");
  expect(shown("code")).toEqual(["touched Taken"]);
});

it("checks rows and keeps their errors on them as they move", () => {
  render(<Order />);
  type("ink", "many");
  expect(shown("pen", "ink")).toEqual(["", ""]);
  blur("ink");
  expect(shown("pen", "ink")).toEqual(["", "Not a number"]);
  const rows = mounted().rows("lines");
  const [pen] = rows.get().rows;
  if (!pen) throw new Error("No row.");
  act(() => rows.move(pen, 1));
  expect(screen.getAllByRole("textbox").slice(-2).map((element) => element.getAttribute("aria-label"))).toEqual(["ink", "pen"]);
  expect(shown("pen", "ink")).toEqual(["", "Not a number"]);
  type("ink", "4");
  expect(shown("pen", "ink")).toEqual(["", ""]);
});

it("validates some fields, and submits the output of all of them", async () => {
  render(<Order />);
  const form = mounted();
  type("confirm", "x");
  expect(form.validate(["total", "lines"])).toEqual({
    status: "valid",
    output: { total: 10, lines: [{ id: "pen", count: 2 }, { id: "ink", count: 3 }] },
  });
  expect(shown("confirm")).toEqual([""]);
  type("confirm", "");
  type("pen", "7");
  const submitted = form.submit();
  await answer();
  expect(await submitted).toMatchObject({ status: "succeeded", result: 20 });
  expect(sent.mock.calls).toEqual([[{ total: 10, code: "", password: "", confirm: "", lines: [{ id: "pen", count: 7 }, { id: "ink", count: 3 }] }]]);
  expect(form.get().values.lines).toEqual([{ id: "pen", count: "7" }, { id: "ink", count: "3" }]);
});

it("checks nothing while an Activity hides the form, and again from the first edit after", async () => {
  const { rerender } = render(page("visible"));
  const form = mounted();
  blur("total");
  blur("code");
  type("code", "a");
  rerender(page("hidden"));
  expect(calls.every(({ signal }) => signal?.aborted)).toBe(true);
  const asked = calls.length;
  act(() => {
    form.field("total").setValue("");
    form.field("code").setValue("b");
  });
  expect(form.validate()).toEqual({ status: "cancelled" });
  await answer("Late");
  expect([calls.length, form.get().errors]).toEqual([asked, {}]);

  rerender(page("visible"));
  expect(mounted()).toBe(form);
  expect(shown("total", "code")).toEqual(["touched", "touched"]);
  type("code", "c");
  type("total", "x");
  expect(shown("total", "code")).toEqual(["touched Not a number", "touched pending"]);
  await answer("Taken");
  expect(shown("code")).toEqual(["touched Taken"]);
});

it("drops its pending checks when it unmounts", async () => {
  const { unmount } = render(<Order />);
  const form = mounted();
  blur("code");
  expect(form.field("code").pending.get()).toBe(true);
  unmount();
  expect([form.field("code").pending.get(), calls[0]?.signal?.aborted]).toEqual([false, true]);
  await answer("Taken");
  form.field("code").handleBlur();
  form.field("code").setValue("b");
  expect([calls.length, form.get().errors]).toEqual([1, {}]);
  expect(form.validate()).toEqual({ status: "cancelled" });
});
