import { act, fireEvent } from "@testing-library/react";
import { type KeyboardEvent, type ReactNode, StrictMode, Suspense, use, useEffect, useId, useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  define,
  each,
  field,
  fieldTiming,
  pipe,
  type Row,
  type RowFieldHandle,
  useFieldState,
  useForm,
  useRows,
  useSubmitStatus,
  useTextRef,
  validate,
  withFields,
  withRows,
  withTimedValidation,
} from "../index.js";
import { settle } from "./helpers.js";

// Editing keyed rows in a page that the server rendered. The form comes from
// `useForm`, and its labels and errors are written out
// here as an app would. Everything hydrates under StrictMode.

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));
const lines = each({ sku: field(""), name: field("", required), quantity: field("", required) }, { keyOf: ({ sku }) => sku });
const fields = { note: field(""), lines };
const start = {
  note: "",
  lines: [
    { sku: "pen", name: "Pens", quantity: "10" },
    { sku: "ink", name: "Ink", quantity: "" },
    { sku: "pad", name: "Pads", quantity: "3" },
  ],
};
type Line = (typeof start.lines)[number];

const onSubmit = vi.fn<(values: typeof start) => Promise<string>>();
const order = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({ fields, defaultValues: start, onSubmit });
const useOrder = () => useForm(order);
type OrderForm = ReturnType<typeof useOrder>;

/** The form of each order on the page, by title. */
const forms = new Map<string, OrderForm>();
/** Live subscriptions of `LineRow`s to their names, one each. */
let live = 0;
/** Set by a test to hold back the hydration of the rows and the status. */
let held: Promise<void> | undefined;

/** `source`, counting its subscriptions in `live`. */
function countSubscriptions(source: RowFieldHandle<string>): RowFieldHandle<string> {
  return {
    ...source,
    subscribe(listener) {
      live++;
      const stop = source.subscribe(listener);
      return () => {
        live--;
        stop();
      };
    },
  };
}

interface CellProps {
  readonly id: string;
  readonly label: string;
  readonly handle: RowFieldHandle<string>;
}

function Cell({ id, label, handle }: CellProps) {
  const { value, errors } = useFieldState(handle);
  const invalid = errors.length > 0 || undefined;
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <input
        ref={useTextRef(handle)}
        id={id}
        value={value}
        aria-invalid={invalid}
        aria-describedby={invalid && `${id}-error`}
        onChange={(event) => handle.setValue(event.target.value)}
        onBlur={() => handle.setTouched()}
      />
      {invalid && <p id={`${id}-error`}>{errors.map(({ message }) => message).join(", ")}</p>}
    </>
  );
}

interface LineRowProps {
  readonly form: OrderForm;
  readonly row: Row;
  readonly index: number;
  readonly id: string;
}

function LineRow({ form, row, index, id }: LineRowProps) {
  const rows = form.rows("lines");
  const [name] = useState(() => countSubscriptions(rows.field(row, "name")));
  /** Alt with an arrow key moves the row and leaves the focus in the input. */
  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    rows.move(row, index + (event.key === "ArrowUp" ? -1 : 1));
  };
  return (
    <li onKeyDown={onKeyDown}>
      <Cell label={`Name of line ${index + 1}`} id={`${id}-name`} handle={name} />
      <Cell label={`Quantity of line ${index + 1}`} id={`${id}-quantity`} handle={rows.field(row, "quantity")} />
      <button type="button" onClick={() => rows.remove(row)}>{`Remove line ${index + 1}`}</button>
    </li>
  );
}

function Lines({ form, id }: Pick<LineRowProps, "form" | "id">) {
  if (held) use(held);
  const rows = useRows(form.rows("lines"));
  return <ol>{rows.map((row, index) => <LineRow key={row.id} form={form} row={row} index={index} id={`${id}-${row.id}`} />)}</ol>;
}

function Status({ form }: Pick<LineRowProps, "form">) {
  return <output>{useSubmitStatus(form).status}</output>;
}

function Order({ title }: { readonly title: string }) {
  const id = useId();
  const form = useOrder();
  useEffect(() => {
    forms.set(title, form);
  }, [form, title]);
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <Suspense fallback={null}>
        <Lines form={form} id={id} />
        <Status form={form} />
      </Suspense>
    </section>
  );
}

const page = <StrictMode><Order title="First" /><Order title="Second" /></StrictMode>;
const recoverable = vi.fn<(error: unknown) => void>();
const consoleError = vi.spyOn(console, "error");
let container: HTMLElement;
let root: Root | undefined;

beforeEach(() => {
  onSubmit.mockReset().mockResolvedValue("saved");
  recoverable.mockReset();
  consoleError.mockReset().mockImplementation(() => {});
  forms.clear();
  live = 0;
  held = undefined;
  container = document.body.appendChild(document.createElement("div"));
});

/** After an unmount, React reported nothing, such as a mismatch or a duplicate key, and no subscription is left. */
function expectClean() {
  expect(consoleError).not.toHaveBeenCalled();
  expect(recoverable).not.toHaveBeenCalled();
  expect(live).toBe(0);
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container.remove();
  expectClean();
});

/** Shows the server's HTML, as a browser does before the scripts run. */
function serve(content: ReactNode = page) {
  container.innerHTML = renderToString(content);
}

async function hydrate(content: ReactNode = page) {
  await act(async () => {
    root = hydrateRoot(container, content, { onRecoverableError: recoverable });
  });
}

/** Holds back the rows. Call what it returns to let them hydrate. */
function hold() {
  let resolve: (() => void) | undefined;
  held = new Promise((done) => { resolve = done; });
  return () => act(async () => { resolve?.(); });
}

function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`No ${what}.`);
  return value;
}

const current = (title = "First") => present(forms.get(title), `form ${title}`);
const values = (title?: string) => current(title).field("lines").get().value;
const skus = (title?: string) => values(title).map(({ sku }) => sku);
const itemOf = (sku: string) => present(values().find((line) => line.sku === sku), `line ${sku}`);
const section = (title = "First") =>
  present([...container.querySelectorAll("section")].find((element) => element.querySelector("h2")?.textContent === title), `section ${title}`);

/** The inputs of one order in document order, each with the text of its `<label>`. */
const labelled = (title?: string) =>
  [...section(title).querySelectorAll("input")].map((element) => ({
    element,
    label: [...(element.labels ?? [])].map(({ textContent }) => textContent).join(", "),
  }));
const input = (label: string, title?: string) =>
  present(labelled(title).find((entry) => entry.label === label)?.element, `input labelled ${label}`);
const labelOf = (element: HTMLElement) => labelled().find((entry) => entry.element === element)?.label;
const shown = (title?: string) => labelled(title).map(({ element, label }) => `${label}: ${element.value}`);
/** The text of the elements that describe `element`. */
const description = (element: HTMLElement) =>
  element.getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent);

/** Types `text` over the selection of the focused input, as a key press does. */
function type(text: string) {
  const { activeElement } = document;
  if (!(activeElement instanceof HTMLInputElement)) throw new Error("No input has the focus.");
  activeElement.setRangeText(text, activeElement.selectionStart ?? 0, activeElement.selectionEnd ?? 0, "end");
  fireEvent.input(activeElement);
}

function press(key: "ArrowUp" | "ArrowDown") {
  fireEvent.keyDown(present(document.activeElement, "focused element"), { key, altKey: true });
}

function select(element: HTMLInputElement, from: number, to: number) {
  act(() => element.focus());
  element.setSelectionRange(from, to);
}

/** The focused element and its selection. */
const caret = () => {
  const { activeElement } = document;
  return activeElement instanceof HTMLInputElement
    ? [activeElement, activeElement.selectionStart, activeElement.selectionEnd]
    : [activeElement];
};

async function submit() {
  await act(async () => {
    void current().submit();
    await settle();
  });
}

const untouched = [
  "Name of line 1: Pens",
  "Quantity of line 1: 10",
  "Name of line 2: Ink",
  "Quantity of line 2: ",
  "Name of line 3: Pads",
  "Quantity of line 3: 3",
];

describe("hydration", () => {
  it("keeps the server's inputs, labels and ids, and starts no subscription on the server", async () => {
    serve();
    expect(live).toBe(0);
    expect(forms.size).toBe(0);
    expect([shown("First"), shown("Second")]).toEqual([untouched, untouched]);
    const elements = [...container.querySelectorAll("[id]")];
    const ids = elements.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);

    await hydrate();
    const hydrated = [...container.querySelectorAll("[id]")];
    expect(hydrated).toHaveLength(elements.length);
    for (const [index, element] of hydrated.entries()) expect(element).toBe(elements[index]);
    expect(elements.map(({ id }) => id)).toEqual(ids);
    expect([shown("First"), shown("Second")]).toEqual([untouched, untouched]);
    expect(live).toBe(6);
  });

  it("keeps the focus and selection from before it, and the next key edits that row", async () => {
    serve();
    const pads = input("Name of line 3");
    select(pads, 1, 3);
    await hydrate();
    expect(caret()).toEqual([pads, 1, 3]);
    expect(document.activeElement).toBe(pads);

    type("en");
    expect(itemOf("pad").name).toBe("Pens");
    expect(caret()).toEqual([pads, 3, 3]);
    expect(shown("Second")).toEqual(untouched);
  });

  it("saves text typed before it to its row, and both keep it through a move", async () => {
    serve();
    const pens = input("Name of line 1");
    select(pens, 4, 4);
    type("!");
    await hydrate();
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!", "Pens!"]);
    expect(caret()).toEqual([pens, 5, 5]);

    press("ArrowDown");
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!", "Pens!"]);
    expect(labelOf(pens)).toBe("Name of line 2");
    expect(caret()).toEqual([pens, 5, 5]);
    expect(values()).toEqual([start.lines[1], { ...start.lines[0], name: "Pens!" }, start.lines[2]]);

    type("?");
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!?", "Pens!?"]);
    expect(shown("Second")).toEqual(untouched);
  });

  it("saves text typed in both inputs of one row", async () => {
    serve();
    for (const label of ["Name of line 1", "Quantity of line 1"]) {
      const element = input(label);
      select(element, element.value.length, element.value.length);
      type("0");
    }
    await hydrate();
    expect(values()).toEqual([{ sku: "pen", name: "Pens0", quantity: "100" }, start.lines[1], start.lines[2]]);
    expect(shown().slice(0, 2)).toEqual(["Name of line 1: Pens0", "Quantity of line 1: 100"]);
  });

  it("keeps the focus in rows that hydrate later than the form", async () => {
    serve();
    const pens = input("Name of line 1");
    select(pens, 1, 3);
    const release = hold();
    await hydrate();
    expect(live).toBe(0);
    expect(shown()).toEqual(untouched);

    await release();
    expect(live).toBe(6);
    expect(caret()).toEqual([pens, 1, 3]);
    press("ArrowDown");
    type("o");
    expect(skus()).toEqual(["ink", "pen", "pad"]);
    expect(itemOf("pen").name).toBe("Pos");
  });

  it("keeps the focus and typed text in their row when the rows moved before they hydrated", async () => {
    serve();
    const elements = labelled().map(({ element }) => element);
    const pens = input("Name of line 1");
    select(pens, 4, 4);
    const release = hold();
    await hydrate();
    type("!");
    // Something outside the rows, such as a sort button, moves them.
    act(() => {
      const rows = current().rows("lines");
      rows.move(present(rows.get().rows[2], "row"), 0);
    });
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!", "Pens"]);

    await release();
    expect(consoleError).not.toHaveBeenCalled();
    expect(recoverable).not.toHaveBeenCalled();
    expect(labelled().map(({ element }) => elements.indexOf(element))).toEqual([4, 5, 0, 1, 2, 3]);
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!", "Pens!"]);
    expect(labelOf(pens)).toBe("Name of line 2");
    expect(caret()).toEqual([pens, 5, 5]);

    type("?");
    expect([pens.value, itemOf("pen").name]).toEqual(["Pens!?", "Pens!?"]);
    expect(values()).toEqual([start.lines[2], { ...start.lines[0], name: "Pens!?" }, start.lines[1]]);
    expect(live).toBe(6);
  });

  it("keeps a newer edit over typed text, but only in the cell it changed", async () => {
    serve();
    const [name, quantity] = [input("Name of line 1"), input("Quantity of line 1")];
    select(name, 4, 4);
    type("!");
    select(quantity, 2, 2);
    type("5");
    const release = hold();
    await hydrate();
    act(() => {
      const rows = current().rows("lines");
      rows.set(present(rows.get().rows[0], "row"), { ...itemOf("pen"), name: "Pencils" });
    });
    await release();
    expect([name.value, quantity.value]).toEqual(["Pencils", "105"]);
    expect(itemOf("pen")).toEqual({ sku: "pen", name: "Pencils", quantity: "105" });
  });

  it("shows errors, a status and a removal from before the rows hydrated", async () => {
    serve();
    const ink = input("Quantity of line 2");
    const pads = input("Name of line 3");
    const release = hold();
    await hydrate();
    await submit();
    act(() => {
      const rows = current().rows("lines");
      rows.remove(present(rows.get().rows[2], "row"));
    });
    expect(shown()).toEqual(untouched);
    expect(section().querySelector("output")?.textContent).toBe("idle");

    await release();
    expect(shown()).toEqual(untouched.slice(0, 4));
    expect(input("Quantity of line 2")).toBe(ink);
    expect(pads.isConnected).toBe(false);
    expect(description(ink)).toEqual(["Required"]);
    expect(section().querySelector("output")?.textContent).toBe("invalid");
  });
});

describe("a focused input", () => {
  it.each([
    { from: 3, key: "ArrowUp", to: 2, order: ["pen", "pad", "ink"] },
    { from: 1, key: "ArrowDown", to: 2, order: ["ink", "pen", "pad"] },
  ] as const)("moves from line $from with $key and keeps its selection for the next edit", async ({ from, key, to, order: moved }) => {
    serve();
    await hydrate();
    const element = input(`Name of line ${from}`);
    const sku = present(start.lines[from - 1], "line").sku;
    const others = values().filter((line) => line.sku !== sku);
    select(element, 1, 3);
    press(key);
    expect(skus()).toEqual(moved);
    expect(document.activeElement).toBe(element);
    expect(caret()).toEqual([element, 1, 3]);
    expect(labelOf(element)).toBe(`Name of line ${to}`);
    // The move isn't a blur.
    const rows = current().rows("lines");
    expect(rows.get().rows.map((row) => rows.field(row, "name").get().touched)).toEqual([false, false, false]);

    type("o");
    type("p");
    expect(itemOf(sku).name).toBe(`Pop${element.value.slice(3)}`);
    expect(caret()).toEqual([element, 3, 3]);
    // The same key goes on from where the row is now.
    press(key);
    type("!");
    expect(document.activeElement).toBe(element);
    expect(skus().indexOf(sku)).toBe(key === "ArrowUp" ? 0 : 2);
    expect(itemOf(sku).name).toBe(element.value);
    expect(element.value).toContain("Pop!");
    expect(values().filter((line) => line.sku !== sku)).toEqual(others);
    expect(shown("Second")).toEqual(untouched);
    expect(live).toBe(6);
    expect(new Set([...container.querySelectorAll("[id]")].map(({ id }) => id)).size).toBe(container.querySelectorAll("[id]").length);
  });

  it("stays in its row when the whole array is replaced in another order", async () => {
    serve();
    await hydrate();
    const element = input("Name of line 1");
    select(element, 4, 4);
    type("!");
    const [pen, ink, pad] = values();
    const fresh: Line = { sku: "cap", name: "Caps", quantity: "1" };
    act(() => current().field("lines").setValue([fresh, ...[pad, ink, pen].flatMap((line) => (line ? [{ ...line }] : []))]));
    expect(document.activeElement).toBe(element);
    expect(caret()).toEqual([element, 5, 5]);
    expect(labelOf(element)).toBe("Name of line 4");
    type("?");
    expect(values().map(({ name }) => name)).toEqual(["Caps", "Pads", "Ink", "Pens!?"]);
    expect(live).toBe(7);
  });

  it("keeps the focus when another row is removed, and an edit in the same commit as a move", async () => {
    serve();
    await hydrate();
    const element = input("Name of line 3");
    select(element, 4, 4);
    fireEvent.click(present(section().querySelector("button"), "button"));
    expect(document.activeElement).toBe(element);
    const rows = current().rows("lines");
    const row = present(rows.get().rows[1], "row");
    act(() => current().run(() => {
      rows.move(row, 0);
      rows.set(row, { ...itemOf("pad"), quantity: "4" });
    }));
    type("!");
    expect(values()).toEqual([{ sku: "pad", name: "Pads!", quantity: "4" }, start.lines[1]]);
    expect(caret()).toEqual([element, 5, 5]);
    expect(live).toBe(5);
  });
});

it("errors stay with the input they describe through a move, and the correction submits the new order", async () => {
  serve();
  await hydrate();
  await submit();
  const element = input("Quantity of line 2");
  expect(section().querySelector("output")?.textContent).toBe("invalid");
  expect([element.getAttribute("aria-invalid"), description(element)]).toEqual(["true", ["Required"]]);

  act(() => element.focus());
  press("ArrowUp");
  expect(document.activeElement).toBe(element);
  expect(labelOf(element)).toBe("Quantity of line 1");
  expect(description(element)).toEqual(["Required"]);
  expect(section().querySelectorAll("[aria-invalid]")).toHaveLength(1);

  type("7");
  expect([element.getAttribute("aria-invalid"), element.getAttribute("aria-describedby")]).toEqual([null, null]);
  await submit();
  expect(section().querySelector("output")?.textContent).toBe("succeeded");
  expect(onSubmit.mock.calls[0]?.[0].lines).toEqual([{ sku: "ink", name: "Ink", quantity: "7" }, start.lines[0], start.lines[2]]);
  expect(section("Second").querySelector("output")?.textContent).toBe("idle");
});

describe("cleanup", () => {
  it("removes a focused row with its label, error and subscription, and late writes to it do nothing", async () => {
    serve();
    await hydrate();
    await submit();
    const element = input("Quantity of line 2");
    const { id } = element;
    act(() => element.focus());
    const rows = current().rows("lines");
    const row = present(rows.get().rows[1], "row");
    act(() => rows.remove(row));
    expect(element.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(section().querySelector(`[for="${id}"], [id^="${id}"]`)).toBeNull();
    expect(live).toBe(5);

    act(() => {
      rows.set(row, { sku: "ink", name: "late", quantity: "" });
      rows.move(row, 0);
    });
    expect(skus()).toEqual(["pen", "pad"]);
    expect(labelled().map(({ label }) => label)).toEqual(
      ["Name of line 1", "Quantity of line 1", "Name of line 2", "Quantity of line 2"],
    );
  });

  it("drops every subscription and the pending submission when the hydrated page goes away", async () => {
    serve();
    await hydrate();
    const form = current();
    select(input("Quantity of line 2"), 0, 0);
    type("7");
    press("ArrowUp");
    onSubmit.mockReturnValue(new Promise(() => {}));
    await submit();
    const pending = form.submit();
    act(() => root?.unmount());
    root = undefined;
    expect(live).toBe(0);
    expect(container.innerHTML).toBe("");
    expect(await pending).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    act(() => form.field("lines").setValue([]));

    // A later request starts from the definition's values.
    serve();
    expect(shown()).toEqual(untouched);
  });
});
