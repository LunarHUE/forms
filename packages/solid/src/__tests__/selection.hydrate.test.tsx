import { afterEach, beforeEach, expect, it } from "vitest";
import { getAs, settle } from "./dom.js";
import { type ContactForm, SelectionApp, selectionHtml } from "./selection-app.js";
import { flush, hydrate, major } from "./solid.js";

// Selections on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  host = document.createElement("div");
  host.innerHTML = selectionHtml;
  document.body.append(host);
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

const elements = () => ["main", "p", "b", "i"].map((name) => getAs(host, name, HTMLElement));

// `selectionHtml` is Solid 2's markup. Solid 1 numbers its elements in another way.
it.skipIf(major === 1).each([false, true])("adopts the server's markup and stays live, edited before hydration: %s", async (edited) => {
  const served = elements();
  let form: ContactForm | undefined;
  dispose = hydrate(() => <SelectionApp onForm={(made) => {
    form = made;
    if (edited) made.field("name").setValue("Grace");
  }} />, host);
  flush();
  await settle();
  expect(elements()).toEqual(served);
  expect(host.textContent).toBe(edited ? "36Graceidle" : "36Adaidle");
  form?.field("name").setValue("Lin");
  form?.field("age").setValue(37);
  const done = form?.submit();
  await settle();
  expect(host.textContent).toBe("37Linsubmitting");
  await done;
  await settle();
  expect(host.textContent).toBe("37Linsucceeded");
  // The same nodes, not new ones with the same text.
  for (const [index, element] of elements().entries()) expect(element).toBe(served[index]);
});
