import { For } from "solid-js";
import { beforeEach, expect, it } from "vitest";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  define,
  each,
  type EachRows,
  field,
  type FormRows,
  type KeyedRows,
  type Row,
  type SolidHeadlessForm,
  withFields,
  withRows,
} from "../index.js";
import { get, mount, settle, typeText } from "./dom.js";

// Keyed rows inside keyed rows of a standalone form, all through the package's entry.

interface Tag {
  id: string;
  label: string;
}
const tags = each({ id: field(""), label: field("") }, { keyOf: ({ id }) => id });
const lines = each({ sku: field(""), tags }, { keyOf: ({ sku }) => sku });
const line = (sku: string, ...labels: string[]) => ({ sku, tags: labels.map((label) => ({ id: label, label })) });
const Order = withRows(withFields(define))({
  fields: { lines },
  defaultValues: { lines: [line("pen", "red", "blue"), line("ink", "red")] },
  onSubmit: (values) => values.lines.map((item) => `${item.sku}: ${item.tags.map(({ label }) => label).join()}`),
});
type OrderForm = SolidHeadlessForm<{ lines: { sku: string; tags: Tag[] }[] }, string[]> & { readonly rows: FormRows<{ lines: typeof lines }> };

/** The inputs whose value was rendered, in order. */
let values: string[];
beforeEach(() => {
  values = [];
});

function TagInput(props: { readonly rows: KeyedRows<Tag>; readonly row: Row; readonly sku: string }) {
  // Each row belongs to one form for good, so reading the props once is enough.
  const { rows, row, sku } = props;
  const label = rows.field(row, "label");
  const state = createFieldState(label);
  const ref = createTextRef(label);
  const name = `${sku}-${rows.field(row, "id").get().value}`;
  const value = () => {
    values.push(name);
    return state().value;
  };
  const flags = () => `${state().dirty ? "dirty" : ""} ${state().touched ? "touched" : ""}`.trim();
  return (
    <input
      ref={ref}
      name={name}
      data-flags={flags()}
      data-errors={state().errors.map(({ message }) => message).join()}
      value={value()}
      onInput={(event) => label.setValue(event.currentTarget.value)}
      onBlur={() => label.setTouched()}
    />
  );
}

function Line(props: { readonly rows: EachRows<typeof lines>; readonly row: Row }) {
  const { rows, row } = props;
  const inner = rows.rows(row, "tags");
  const list = createRows(inner);
  const sku = rows.field(row, "sku").get().value;
  return (
    <li>
      <For each={list()}>{(tag) => <TagInput rows={inner} row={tag} sku={sku} />}</For>
    </li>
  );
}

function setup() {
  let made: OrderForm | undefined;
  const { host, dispose } = mount(() => {
    const form = createForm(Order);
    made = form;
    const rows = form.rows("lines");
    const list = createRows(rows);
    return (
      <ul>
        <For each={list()}>{(row) => <Line rows={rows} row={row} />}</For>
      </ul>
    );
  });
  if (!made) throw new Error("No form is mounted.");
  const form = made;
  const rows = form.rows("lines");
  const [pen, ink] = rows.get().rows;
  if (!pen || !ink) throw new Error("The form starts with two lines.");
  const inner = rows.rows(pen, "tags");
  const [red, blue] = inner.get().rows;
  if (!red || !blue) throw new Error("The first line starts with two tags.");
  const shown = () => [...host.querySelectorAll("input")].map(({ name, value }) => `${name}: ${value}`);
  return { host, dispose, form, rows, pen, ink, inner, red, blue, shown };
}

it("keeps the input, focus and selection of an inner row through moves of its parent and its own", async () => {
  const { host, form, rows, pen, inner, red, shown } = setup();
  const element = get(host, "[name=pen-red]");
  element.focus();
  element.setSelectionRange(1, 2);
  rows.move(pen, 1);
  await settle();
  await settle();
  inner.move(red, 1);
  await settle();
  await settle();
  expect(shown()).toEqual(["ink-red: red", "pen-blue: blue", "pen-red: red"]);
  expect([get(host, "[name=pen-red]") === element, document.activeElement === element, element.selectionStart, element.selectionEnd]).toEqual([true, true, 1, 2]);
  values = [];
  typeText(element, "crimson");
  await settle();
  expect(values).toEqual(["pen-red"]);
  expect(await form.submit()).toMatchObject({ result: ["ink: red", "pen: blue,crimson"] });
});

it("shows dirty and touched on the edited input alone, through moves, a removal and a reset", async () => {
  const { host, form, rows, pen, inner, red, blue } = setup();
  const flags = () => [...host.querySelectorAll("input")].map(({ name, dataset }) => `${name}: ${dataset["flags"]}`);
  get(host, "[name=pen-red]").dispatchEvent(new FocusEvent("blur"));
  await settle();
  typeText(get(host, "[name=pen-red]"), "crimson");
  await settle();
  expect(flags()).toEqual(["pen-red: dirty touched", "pen-blue: ", "ink-red: "]);
  rows.move(pen, 1);
  inner.move(red, 1);
  await settle();
  expect(flags()).toEqual(["ink-red: ", "pen-blue: ", "pen-red: dirty touched"]);
  inner.remove(blue);
  typeText(get(host, "[name=pen-red]"), "red");
  await settle();
  expect(flags()).toEqual(["ink-red: ", "pen-red: touched"]);
  form.reset();
  await settle();
  expect(flags()).toEqual(["pen-red: ", "pen-blue: ", "ink-red: "]);
});

it("shows an error on its input alone, through moves of both rows, until that input is edited", async () => {
  const { host, form, rows, pen, ink, inner, red, blue } = setup();
  const errors = () => [...host.querySelectorAll("input")].map(({ name, dataset }) => `${name}: ${dataset["errors"]}`);
  inner.field(red, "label").setErrors({ message: "Taken" });
  await settle();
  expect(errors()).toEqual(["pen-red: Taken", "pen-blue: ", "ink-red: "]);
  rows.move(pen, 1);
  inner.move(red, 1);
  await settle();
  expect(errors()).toEqual(["ink-red: ", "pen-blue: ", "pen-red: Taken"]);
  typeText(get(host, "[name=pen-blue]"), "navy");
  typeText(get(host, "[name=ink-red]"), "crimson");
  await settle();
  expect(errors()).toEqual(["ink-red: ", "pen-blue: ", "pen-red: Taken"]);
  typeText(get(host, "[name=pen-red]"), "crimson");
  await settle();
  expect(errors()).toEqual(["ink-red: ", "pen-blue: ", "pen-red: "]);
  inner.field(blue, "label").setErrors({ message: "Short" });
  inner.field(red, "label").setErrors({ message: "Taken" });
  inner.remove(blue);
  rows.remove(ink);
  await settle();
  expect(errors()).toEqual(["pen-red: Taken"]);
  form.reset();
  await settle();
  expect(errors()).toEqual(["pen-red: ", "pen-blue: ", "ink-red: "]);
});

it("removes a parent with its inner rows, ignores late writes, goes back on a reset and stops when disposed", async () => {
  const { dispose, form, rows, pen, ink, inner, red, blue, shown } = setup();
  inner.remove(blue);
  rows.remove(pen);
  await settle();
  inner.field(red, "label").setValue("late");
  inner.insert(0, { id: "late", label: "late" });
  rows.rows(ink, "tags").insert(1, { id: "black", label: "black" });
  await settle();
  expect(shown()).toEqual(["ink-red: red", "ink-black: black"]);
  form.reset();
  await settle();
  expect(shown()).toEqual(["pen-red: red", "pen-blue: blue", "ink-red: red"]);
  dispose();
  values = [];
  inner.field(red, "label").setValue("late");
  await settle();
  expect(values).toEqual([]);
});
