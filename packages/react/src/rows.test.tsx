import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode, Suspense, use, useEffect } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  define,
  each,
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

// Keyed rows of a standalone form, all through the package's entry.

const lines = each({ sku: field(""), name: field("") }, { keyOf: ({ sku }) => sku });
interface Line {
  sku: string;
  name: string;
}
const start: Line[] = [
  { sku: "pen", name: "Pens" },
  { sku: "ink", name: "Ink" },
  { sku: "pad", name: "Pads" },
];
const order = withRows(withFields(define))({
  fields: { lines },
  defaultValues: { lines: start },
  onSubmit: (values) => values.lines.map(({ name }) => name).join(),
});
type OrderForm = HeadlessForm<{ lines: Line[] }, string> & { readonly rows: FormRows<{ lines: typeof lines }> };

let form: OrderForm | undefined;
/** Set by a test to hold back the hydration of the rows. */
let held: Promise<void> | undefined;
let cleanUp: (() => void)[] = [];
const commits: Commits = new Map();
const onRecoverableError = vi.fn<(error: unknown) => void>();

beforeEach(() => {
  form = undefined;
  held = undefined;
  onRecoverableError.mockClear();
  vi.spyOn(console, "error");
});

afterEach(() => {
  for (const undo of cleanUp) undo();
  cleanUp = [];
  // React reports a hydration mismatch in one and everything else in the other.
  const reports = [...onRecoverableError.mock.calls, ...vi.mocked(console.error).mock.calls];
  vi.restoreAllMocks();
  if (reports.length > 0) throw new Error(`React reports during the test:\n${reports.map((args) => args.map(String).join(" ")).join("\n")}`);
});

function LineRow({ rows, row }: { readonly rows: KeyedRows<Line>; readonly row: Row }) {
  useCommits(commits, row.id);
  const name = rows.field(row, "name");
  const { value } = useFieldState(name);
  const { value: sku } = useFieldState(rows.field(row, "sku"));
  return <input ref={useTextRef(name)} aria-label={sku} value={value} onChange={(event) => name.setValue(event.target.value)} />;
}

function Lines({ rows }: { readonly rows: KeyedRows<Line> }) {
  useCommits(commits, "list");
  if (held) use(held);
  return useRows(rows).map((row) => <LineRow key={row.id} rows={rows} row={row} />);
}

function Order() {
  const made = useForm(order);
  useEffect(() => {
    form = made;
  }, [made]);
  return (
    <Suspense>
      <Lines rows={made.rows("lines")} />
    </Suspense>
  );
}

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const shown = () => screen.getAllByRole<HTMLInputElement>("textbox").map(({ value }) => value);
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } });

function mounted() {
  if (!form) throw new Error("No form is mounted.");
  const rows = form.rows("lines");
  const row = (sku: string) => {
    const { items, rows: list } = rows.get();
    const found = list[items.findIndex((item) => item.sku === sku)];
    if (!found) throw new Error(`No row ${sku}.`);
    return found;
  };
  return { form, rows, row };
}

/** Focuses the input and selects a part of its text. */
function select(label: string) {
  const element = input(label);
  element.focus();
  element.setSelectionRange(1, 2, "backward");
  return element;
}
const caret = ({ selectionStart, selectionEnd, selectionDirection }: HTMLInputElement) => [selectionStart, selectionEnd, selectionDirection];

function serve(app: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  cleanUp.push(() => container.remove());
  container.innerHTML = renderToString(app);
  return async () => {
    const root = await act(() => hydrateRoot(container, app, { onRecoverableError }));
    cleanUp.unshift(() => act(() => root.unmount()));
  };
}
const page = (
  <StrictMode>
    <Order />
  </StrictMode>
);

it("renders only the row that was edited, and only the list for a move", () => {
  render(<Order />);
  const { rows, row } = mounted();
  commits.clear();
  type("ink", "Inks");
  expect([shown(), Object.fromEntries(commits)]).toEqual([["Pens", "Inks", "Pads"], { [row("ink").id]: 1 }]);
  commits.clear();
  const pen = row("pen");
  act(() => rows.move(pen, 2));
  expect(shown()).toEqual(["Inks", "Pads", "Pens"]);
  expect(commits.get("list")).toBe(1);
});

it("keeps the element, focus and selection of a moved row, and edits it there", async () => {
  render(<Order />);
  const { form: made, rows, row } = mounted();
  for (const sku of ["pen", "ink", "pad"]) {
    for (const to of [0, 1, 2]) {
      const element = select(sku);
      act(() => rows.move(row(sku), to));
      expect([input(sku) === element, document.activeElement === element]).toEqual([true, true]);
      expect(caret(element)).toEqual([1, 2, "backward"]);
    }
  }
  type("pen", "Pencils");
  expect(await act(() => made.submit())).toMatchObject({ result: "Pencils,Ink,Pads" });
});

it("adds and removes rows and goes back on a reset", () => {
  render(<Order />);
  const { form: made, rows, row } = mounted();
  const pen = row("pen");
  const late = rows.field(pen, "name");
  act(() => rows.remove(pen));
  act(() => rows.insert(0, { sku: "cap", name: "Caps" }));
  expect(shown()).toEqual(["Caps", "Ink", "Pads"]);
  act(() => late.setValue("Late"));
  expect(shown()).toEqual(["Caps", "Ink", "Pads"]);
  act(() => made.reset());
  expect(shown()).toEqual(["Pens", "Ink", "Pads"]);
});

it("keeps text typed before hydration on its row through a move", async () => {
  const hydrate = serve(page);
  const served = input("pen");
  served.value = "Pens!";
  select("pen");
  await hydrate();
  const { rows, row } = mounted();
  expect(rows.get().items[0]).toEqual({ sku: "pen", name: "Pens!" });
  act(() => rows.move(row("pen"), 2));
  expect(shown()).toEqual(["Ink", "Pads", "Pens!"]);
  expect([input("pen") === served, document.activeElement === served, caret(served)]).toEqual([true, true, [1, 2, "backward"]]);
});

it("hydrates rows late, after some moved, changed or went away", async () => {
  const hydrate = serve(page);
  const served = input("pad");
  let release: (() => void) | undefined;
  held = new Promise((resolve) => {
    release = resolve;
  });
  await hydrate();
  const { rows, row } = mounted();
  served.value = "Pads!";
  // The focus asks React to hydrate the rows, which are still held back.
  await act(async () => {
    select("pad");
  });
  act(() => {
    rows.move(row("pad"), 0);
    rows.field(row("pen"), "name").setValue("Pencils");
    rows.remove(row("ink"));
  });
  await act(async () => {
    release?.();
    await held;
  });
  expect(shown()).toEqual(["Pads!", "Pencils"]);
  expect([input("pad") === served, document.activeElement === served]).toEqual([true, true]);
  expect(rows.get().items.map(({ name }) => name)).toEqual(["Pads!", "Pencils"]);
});
