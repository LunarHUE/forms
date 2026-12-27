import { afterEach, beforeEach, expect, it } from "vitest";
import { get, settle, typeText } from "./dom.js";
import { type OrderForm, RowsApp, rowsHtml } from "./rows-app.js";
import { flush, hydrate } from "./solid.js";

// Keyed rows on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;
let values: string[];

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = rowsHtml;
  document.body.append(host);
  values = [];
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

async function hydrateApp(onForm?: (form: OrderForm) => void) {
  let made: OrderForm | undefined;
  dispose = hydrate(
    () => (
      <RowsApp
        onForm={(form) => {
          made = form;
          onForm?.(form);
        }}
        onValue={(id) => values.push(id)}
      />
    ),
    host,
  );
  if (!made) throw new Error("No form is mounted.");
  const form = made;
  flush();
  await settle();
  await settle();
  const rows = form.rows("lines");
  return { form, rows, row: (sku: string) => rowOf(form, sku) };
}

function rowOf(form: OrderForm, sku: string) {
  const { items, rows } = form.rows("lines").get();
  const row = rows[items.findIndex((item) => item.sku === sku)];
  if (!row) throw new Error(`No row ${sku}.`);
  return row;
}

const input = (sku: string) => get(host, `[name=${sku}]`);
const shown = () => [...host.querySelectorAll("input")].map(({ name, value }) => `${name}: ${value}`);
const caret = ({ selectionStart, selectionEnd, selectionDirection }: HTMLInputElement) => [selectionStart, selectionEnd, selectionDirection];

/** Focuses the input and selects a part of its text. */
function select(sku: string) {
  const element = input(sku);
  element.focus();
  element.setSelectionRange(1, 2, "backward");
  return element;
}

it("adopts the server's rows and updates only the value that was edited", async () => {
  const served = [...host.querySelectorAll("*")];
  const { rows, row } = await hydrateApp();
  const now = [...host.querySelectorAll("*")];
  expect(now.length === served.length && now.every((element, index) => element === served[index])).toBe(true);
  values = [];
  typeText(input("ink"), "Inks");
  await settle();
  expect([shown(), values]).toEqual([["pen: Pens", "ink: Inks", "pad: Pads"], [row("ink").id]]);
  rows.move(row("pen"), 2);
  await settle();
  expect([shown(), values.length]).toEqual([["ink: Inks", "pad: Pads", "pen: Pens"], 1]);
});

it("keeps the element, focus and selection of a moved row, and edits it there", async () => {
  const { form, rows, row } = await hydrateApp();
  for (const sku of ["pen", "ink", "pad"]) {
    for (const to of [0, 1, 2]) {
      const element = select(sku);
      rows.move(row(sku), to);
      await settle();
      await settle();
      expect([input(sku) === element, document.activeElement === element]).toEqual([true, true]);
      expect(caret(element)).toEqual([1, 2, "backward"]);
    }
  }
  typeText(input("pen"), "Pencils");
  expect(await form.submit()).toMatchObject({ result: "Pencils,Ink,Pads" });
});

it("adds and removes rows, goes back on a reset, and stops when disposed", async () => {
  const { form, rows, row } = await hydrateApp();
  const late = rows.field(row("pen"), "name");
  rows.remove(row("pen"));
  rows.insert(0, { sku: "cap", name: "Caps" });
  late.setValue("Late");
  await settle();
  expect(shown()).toEqual(["cap: Caps", "ink: Ink", "pad: Pads"]);
  form.reset();
  await settle();
  expect(shown()).toEqual(["pen: Pens", "ink: Ink", "pad: Pads"]);
  dispose?.();
  dispose = undefined;
  values = [];
  rows.field(row("ink"), "name").setValue("Late");
  await settle();
  expect(values).toEqual([]);
});

it("keeps text typed before hydration on its row through a move", async () => {
  const served = input("pen");
  served.value = "Pens!";
  select("pen");
  const { rows, row } = await hydrateApp();
  expect(rows.get().items[0]).toEqual({ sku: "pen", name: "Pens!" });
  rows.move(row("pen"), 2);
  await settle();
  await settle();
  expect(shown()).toEqual(["ink: Ink", "pad: Pads", "pen: Pens!"]);
  expect([input("pen") === served, document.activeElement === served, caret(served)]).toEqual([true, true, [1, 2, "backward"]]);
});

it("shows a move and an edit made while the page hydrated", async () => {
  await hydrateApp((form) => {
    const rows = form.rows("lines");
    rows.move(rowOf(form, "pad"), 0);
    rows.field(rowOf(form, "pen"), "name").setValue("Pencils");
  });
  expect(shown()).toEqual(["pad: Pads", "pen: Pencils", "ink: Ink"]);
});

it("leaves the focus alone when the code that moved a row then blurs it or focuses another", async () => {
  const { rows, row } = await hydrateApp();
  const pen = select("pen");
  rows.move(row("pen"), 2);
  // Solid 1 has moved it by now, and Solid 2 does on this flush.
  flush();
  expect(document.activeElement).toBe(pen);
  pen.blur();
  await settle();
  await settle();
  expect(document.activeElement).toBe(document.body);

  pen.focus();
  rows.move(row("pen"), 0);
  pen.blur();
  await settle();
  await settle();
  expect(document.activeElement).toBe(document.body);

  pen.focus();
  rows.move(row("pen"), 1);
  input("ink").focus();
  await settle();
  expect(document.activeElement).toBe(input("ink"));
});
