import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import {
  define,
  each,
  type EachRows,
  field,
  type FormRows,
  type HeadlessForm,
  type KeyedRows,
  type Row,
  useFieldState,
  useForm,
  useRows,
  useTextRef,
  withFields,
  withRows,
} from "./index.js";
import { type Commits, useCommits } from "./test/helpers.js";

// Keyed rows inside keyed rows of a standalone form, all through the package's entry.

interface Tag {
  id: string;
  label: string;
}
const tags = each({ id: field(""), label: field("") }, { keyOf: ({ id }) => id });
const lines = each({ sku: field(""), tags }, { keyOf: ({ sku }) => sku });
const line = (sku: string, ...labels: string[]) => ({ sku, tags: labels.map((label) => ({ id: label, label })) });
const order = withRows(withFields(define))({
  fields: { lines },
  defaultValues: { lines: [line("pen", "red", "blue"), line("ink", "red")] },
  onSubmit: (values) => values.lines.map((item) => `${item.sku}: ${item.tags.map(({ label }) => label).join()}`),
});
type OrderForm = HeadlessForm<{ lines: { sku: string; tags: Tag[] }[] }, string[]> & { readonly rows: FormRows<{ lines: typeof lines }> };

let form: OrderForm | undefined;
const commits: Commits = new Map();
beforeEach(() => {
  form = undefined;
});

function TagInput({ rows, row, sku }: { readonly rows: KeyedRows<Tag>; readonly row: Row; readonly sku: string }) {
  const label = rows.field(row, "label");
  const { value, dirty, touched, errors } = useFieldState(label);
  const { value: id } = useFieldState(rows.field(row, "id"));
  useCommits(commits, `${sku} ${id}`);
  return (
    <input
      ref={useTextRef(label)}
      aria-label={`${sku} ${id}`}
      data-flags={`${dirty ? "dirty" : ""} ${touched ? "touched" : ""}`.trim()}
      data-errors={errors.map(({ message }) => message).join()}
      value={value}
      onChange={(event) => label.setValue(event.target.value)}
      onBlur={() => label.setTouched()}
    />
  );
}

function Line({ rows, row }: { readonly rows: EachRows<typeof lines>; readonly row: Row }) {
  const { value: sku } = useFieldState(rows.field(row, "sku"));
  const inner = rows.rows(row, "tags");
  useCommits(commits, sku);
  return useRows(inner).map((tag) => <TagInput key={tag.id} rows={inner} row={tag} sku={sku} />);
}

function Order() {
  const made = useForm(order);
  useEffect(() => {
    form = made;
  }, [made]);
  const rows = made.rows("lines");
  return useRows(rows).map((row) => <Line key={row.id} rows={rows} row={row} />);
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const shown = () => screen.queryAllByRole<HTMLInputElement>("textbox").map((element) => `${element.getAttribute("aria-label")}: ${element.value}`);
const flags = () => screen.queryAllByRole("textbox").map((element) => `${element.getAttribute("aria-label")}: ${element.dataset["flags"]}`);
const errors = () => screen.queryAllByRole("textbox").map((element) => `${element.getAttribute("aria-label")}: ${element.dataset["errors"]}`);

function mounted() {
  if (!form) throw new Error("No form is mounted.");
  const rows = form.rows("lines");
  const [pen, ink] = rows.get().rows;
  if (!pen || !ink) throw new Error("The form starts with two lines.");
  const inner = rows.rows(pen, "tags");
  const [red, blue] = inner.get().rows;
  if (!red || !blue) throw new Error("The first line starts with two tags.");
  return { form, rows, pen, ink, inner, red, blue };
}

/** Focuses the input and selects a part of its text. */
function select(label: string) {
  const element = input(label);
  element.focus();
  element.setSelectionRange(1, 2);
  return element;
}

it("keeps the input, focus and selection of an inner row through moves of its parent and its own", async () => {
  render(<Order />);
  const { form: made, rows, pen, inner, red } = mounted();
  const element = select("pen red");
  act(() => rows.move(pen, 1));
  act(() => inner.move(red, 1));
  expect(shown()).toEqual(["ink red: red", "pen blue: blue", "pen red: red"]);
  expect([input("pen red") === element, document.activeElement === element, element.selectionStart, element.selectionEnd]).toEqual([true, true, 1, 2]);
  fireEvent.change(element, { target: { value: "crimson" } });
  expect(await act(() => made.submit())).toMatchObject({ result: ["ink: red", "pen: blue,crimson"] });
});

it("renders only the inner row that was edited, and only its list for a move", () => {
  render(<Order />);
  const { inner, red } = mounted();
  commits.clear();
  fireEvent.change(input("pen red"), { target: { value: "crimson" } });
  expect(Object.fromEntries(commits)).toEqual({ "pen red": 1 });
  commits.clear();
  act(() => inner.move(red, 1));
  expect([commits.get("pen"), commits.get("ink"), commits.get("ink red")]).toEqual([1, undefined, undefined]);
});

it("shows dirty and touched on the edited input alone, through moves, a removal and a reset", () => {
  render(<Order />);
  const { form: made, rows, pen, inner, red, blue } = mounted();
  commits.clear();
  fireEvent.blur(input("pen red"));
  fireEvent.change(input("pen red"), { target: { value: "crimson" } });
  expect(Object.fromEntries(commits)).toEqual({ "pen red": 2 });
  act(() => rows.move(pen, 1));
  act(() => inner.move(red, 1));
  expect(flags()).toEqual(["ink red: ", "pen blue: ", "pen red: dirty touched"]);
  act(() => inner.remove(blue));
  expect(flags()).toEqual(["ink red: ", "pen red: dirty touched"]);
  fireEvent.change(input("pen red"), { target: { value: "red" } });
  expect(flags()).toEqual(["ink red: ", "pen red: touched"]);
  act(() => made.reset());
  expect(flags()).toEqual(["pen red: ", "pen blue: ", "ink red: "]);
});

it("shows an error on its input alone, through moves of both rows, until that input is edited", () => {
  render(<Order />);
  const { form: made, rows, pen, ink, inner, red, blue } = mounted();
  commits.clear();
  act(() => inner.field(red, "label").setErrors({ message: "Taken" }));
  expect(Object.fromEntries(commits)).toEqual({ "pen red": 1 });
  act(() => rows.move(pen, 1));
  act(() => inner.move(red, 1));
  expect(errors()).toEqual(["ink red: ", "pen blue: ", "pen red: Taken"]);
  fireEvent.change(input("pen blue"), { target: { value: "navy" } });
  fireEvent.change(input("ink red"), { target: { value: "crimson" } });
  expect(errors()).toEqual(["ink red: ", "pen blue: ", "pen red: Taken"]);
  fireEvent.change(input("pen red"), { target: { value: "crimson" } });
  expect(errors()).toEqual(["ink red: ", "pen blue: ", "pen red: "]);
  act(() => {
    inner.field(blue, "label").setErrors({ message: "Short" });
    inner.field(red, "label").setErrors({ message: "Taken" });
  });
  act(() => inner.remove(blue));
  act(() => rows.remove(ink));
  expect(errors()).toEqual(["pen red: Taken"]);
  act(() => made.reset());
  expect(errors()).toEqual(["pen red: ", "pen blue: ", "ink red: "]);
});

it("removes a parent with its inner rows, ignores late writes and goes back on a reset", () => {
  render(<Order />);
  const { form: made, rows, pen, ink, inner, red, blue } = mounted();
  act(() => inner.remove(blue));
  act(() => rows.remove(pen));
  act(() => {
    inner.field(red, "label").setValue("late");
    inner.insert(0, { id: "late", label: "late" });
  });
  act(() => rows.rows(ink, "tags").insert(1, { id: "black", label: "black" }));
  expect(shown()).toEqual(["ink red: red", "ink black: black"]);
  act(() => made.reset());
  expect(shown()).toEqual(["pen red: red", "pen blue: blue", "ink red: red"]);
});

it("hydrates inner rows and keeps text typed before on its row", async () => {
  const page = (
    <StrictMode>
      <Order />
    </StrictMode>
  );
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  const served = input("pen blue");
  served.value = "navy";
  const onRecoverableError = vi.fn<(error: unknown) => void>();
  const root = await act(() => hydrateRoot(container, page, { onRecoverableError }));
  const { rows, pen } = mounted();
  act(() => rows.move(pen, 1));
  expect(shown()).toEqual(["ink red: red", "pen red: red", "pen blue: navy"]);
  expect([input("pen blue") === served, onRecoverableError.mock.calls]).toEqual([true, []]);
  act(() => root.unmount());
  container.remove();
});
