import { For } from "solid-js";
import { beforeEach, expect, it, vi } from "vitest";
import { withValidation } from "../../../core/src/define/with-validation.js";
import { schemaField } from "../../../core/src/fields/schema.js";
import {
  createFieldState,
  createForm,
  createRows,
  define,
  each,
  field,
  type FieldState,
  pipe,
  type RowFieldHandle,
  type RowFieldState,
  type SolidHeadlessForm,
  type StandardSchemaV1,
  type StateHandle,
  withFields,
  withRows,
} from "../index.js";
import { get, mount, settle, typeText } from "./dom.js";

// `createForm` with schemas that change the type of a value. `withValidation` isn't exported yet, so it comes from core's source.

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

beforeEach(() => {
  wait = () => undefined;
  sent.mockClear();
});

interface InputProps {
  readonly name: string;
  readonly state: FieldState<string> | RowFieldState<string>;
  readonly onValue: (value: string) => void;
}

function TextInput(props: InputProps) {
  const messages = () => props.state.errors.map(({ message }) => message).join();
  return <input name={props.name} data-errors={messages()} value={props.state.value} onInput={(event) => props.onValue(event.currentTarget.value)} />;
}

function Total(props: { readonly handle: StateHandle<string> }) {
  const state = createFieldState(props.handle);
  return <TextInput name="total" state={state()} onValue={(value) => props.handle.setValue(value)} />;
}

function Count(props: { readonly id: string; readonly handle: RowFieldHandle<string> }) {
  const state = createFieldState(props.handle);
  return <TextInput name={props.id} state={state()} onValue={(value) => props.handle.setValue(value)} />;
}

function mountOrder() {
  let made: SolidHeadlessForm<Values, number> | undefined;
  const { host, dispose } = mount(() => {
    const form = createForm(order, { total: "10" });
    made = form;
    const rows = form.rows("lines");
    const list = createRows(rows);
    return (
      <>
        <Total handle={form.field("total")} />
        <For each={list()}>{(row) => <Count id={rows.field(row, "id").get().value} handle={rows.field(row, "count")} />}</For>
      </>
    );
  });
  if (!made) throw new Error("No form is mounted.");
  const input = (name: string) => get(host, `[name=${name}]`);
  const type = async (name: string, value: string) => {
    typeText(input(name), value);
    await settle();
  };
  return { form: made, unmount: dispose, input, type };
}

it("shows and edits text, and submits the numbers its schemas return", async () => {
  const { form, input, type } = mountOrder();
  await type("total", "20");
  await type("ink", "5");
  const edited = { total: "20", lines: [{ id: "pen", count: "2" }, { id: "ink", count: "5" }] };
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: 27 });
  await settle();
  expect(sent.mock.calls).toEqual([[{ total: 20, lines: [{ id: "pen", count: 2 }, { id: "ink", count: 5 }] }, edited]]);
  expect(form.get().values).toEqual(edited);
  expect([input("total").value, input("ink").value]).toEqual(["20", "5"]);
  // The next submit parses the text again.
  await type("pen", "4");
  expect(await form.submit()).toMatchObject({ result: 29 });
});

it("shows a refused row's error and submits once it is corrected", async () => {
  const { form, input, type } = mountOrder();
  await type("ink", "many");
  expect(await form.submit()).toMatchObject({ status: "invalid" });
  await settle();
  expect(["total", "pen", "ink"].map((label) => input(label).dataset["errors"])).toEqual(["", "", "Not a number"]);
  expect([input("ink").value, sent.mock.calls]).toEqual(["many", []]);
  await type("ink", "1");
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: 13 });
  await settle();
  expect(input("ink").dataset["errors"]).toBe("");
});

it("submits the asynchronous output of the values it started with", async () => {
  const release: (() => void)[] = [];
  wait = () => new Promise((resolve) => release.push(resolve));
  const { form, input, type } = mountOrder();
  const pending = form.submit();
  await type("pen", "100");
  expect(sent).not.toHaveBeenCalled();
  for (const done of release) done();
  expect(await pending).toMatchObject({ status: "succeeded", result: 15 });
  await settle();
  expect(input("pen").value).toBe("100");
});

it("settles as failed when a schema rejects, and as cancelled when unmounted before it answers", async () => {
  const failure = new Error("offline");
  wait = () => Promise.reject(failure);
  const { form, unmount } = mountOrder();
  expect(await form.submit()).toMatchObject({ status: "failed", error: failure });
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
