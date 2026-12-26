import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { withValidation } from "../../core/src/define/with-validation.js";
import { schemaField } from "../../core/src/fields/schema.js";
import {
  define,
  each,
  field,
  type FieldState,
  type HeadlessForm,
  pipe,
  type RowFieldHandle,
  type RowFieldState,
  type StandardSchemaV1,
  type StateHandle,
  useFieldState,
  useForm,
  useRows,
  withFields,
  withRows,
} from "./index.js";

// `useForm` with schemas that change the type of a value. `withValidation` isn't exported yet, so it comes from core's source.

/** Text to a number. `wait` holds back the answer for a text, or rejects. */
let wait: (text: string) => Promise<void> | undefined = () => undefined;
const parse = (text: string) => (text && !Number.isNaN(Number(text)) ? { value: Number(text) } : { issues: [{ message: "Not a number" }] });
const amount: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => {
      const text = String(value);
      return wait(text)?.then(() => parse(text)) ?? parse(text);
    },
  },
};

const lines = each({ id: field(""), count: schemaField(amount, "1") }, { keyOf: ({ id }) => id });
const sent = vi.fn<(output: { total: number; lines: { id: string; count: number }[] }, input: unknown) => void>();
const order = pipe(define, withFields, withRows, withValidation)((props: { readonly total: string }) => ({
  fields: { total: schemaField(amount), lines },
  defaultValues: { total: props.total, lines: [{ id: "pen", count: "2" }, { id: "ink", count: "3" }] },
  onSubmit: async (values, { input }) => {
    sent(values, input);
    return values.lines.reduce((sum, { count }) => sum + count, values.total);
  },
}));

interface Values {
  total: string;
  lines: { id: string; count: string }[];
}
let current: HeadlessForm<Values, number> | undefined;

beforeEach(() => {
  wait = () => undefined;
  sent.mockClear();
  current = undefined;
});

interface InputProps {
  readonly label: string;
  readonly state: FieldState<string> | RowFieldState<string>;
  readonly onValue: (value: string) => void;
}

function TextInput({ label, state: { value, errors }, onValue }: InputProps) {
  const messages = errors.map(({ message }) => message).join();
  return <input aria-label={label} data-errors={messages} value={value} onChange={(event) => onValue(event.target.value)} />;
}

function Total({ handle }: { readonly handle: StateHandle<string> }) {
  return <TextInput label="total" state={useFieldState(handle)} onValue={(value) => handle.setValue(value)} />;
}

function Count({ id, handle }: { readonly id: string; readonly handle: RowFieldHandle<string> }) {
  return <TextInput label={id} state={useFieldState(handle)} onValue={(value) => handle.setValue(value)} />;
}

function Order() {
  const made = useForm(order, { total: "10" });
  const rows = made.rows("lines");
  useEffect(() => {
    current = made;
  }, [made]);
  return (
    <>
      <Total handle={made.field("total")} />
      {useRows(rows).map((row) => (
        <Count key={row.id} id={rows.field(row, "id").get().value} handle={rows.field(row, "count")} />
      ))}
    </>
  );
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });

function mountOrder() {
  const { unmount } = render(<Order />);
  if (!current) throw new Error("No form is mounted.");
  return { form: current, unmount };
}

it("shows and edits text, and submits the numbers its schemas return", async () => {
  const { form } = mountOrder();
  type("total", "20");
  type("ink", "5");
  const edited = { total: "20", lines: [{ id: "pen", count: "2" }, { id: "ink", count: "5" }] };
  expect(await act(() => form.submit())).toMatchObject({ status: "succeeded", result: 27 });
  expect(sent.mock.calls).toEqual([[{ total: 20, lines: [{ id: "pen", count: 2 }, { id: "ink", count: 5 }] }, edited]]);
  expect(form.get().values).toEqual(edited);
  expect([input("total").value, input("ink").value]).toEqual(["20", "5"]);
  // The next submit parses the text again.
  type("pen", "4");
  expect(await act(() => form.submit())).toMatchObject({ result: 29 });
});

it("shows a refused row's error and submits once it is corrected", async () => {
  const { form } = mountOrder();
  type("ink", "many");
  expect(await act(() => form.submit())).toMatchObject({ status: "invalid" });
  expect(["total", "pen", "ink"].map((label) => input(label).dataset["errors"])).toEqual(["", "", "Not a number"]);
  expect([input("ink").value, sent.mock.calls]).toEqual(["many", []]);
  type("ink", "1");
  expect(await act(() => form.submit())).toMatchObject({ status: "succeeded", result: 13 });
  expect(input("ink").dataset["errors"]).toBe("");
});

it("submits the asynchronous output of the values it started with", async () => {
  const release: (() => void)[] = [];
  wait = () => new Promise((resolve) => release.push(resolve));
  const { form } = mountOrder();
  const pending = form.submit();
  type("pen", "100");
  expect(sent).not.toHaveBeenCalled();
  await act(async () => {
    for (const done of release) done();
    await pending;
  });
  expect(await pending).toMatchObject({ status: "succeeded", result: 15 });
  expect(input("pen").value).toBe("100");
});

it("settles as failed when a schema rejects, and as cancelled when unmounted before it answers", async () => {
  const failure = new Error("offline");
  wait = () => Promise.reject(failure);
  const { form, unmount } = mountOrder();
  expect(await act(() => form.submit())).toMatchObject({ status: "failed", error: failure });
  let release: (() => void) | undefined;
  wait = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const pending = form.submit();
  unmount();
  release?.();
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(sent).not.toHaveBeenCalled();
});
