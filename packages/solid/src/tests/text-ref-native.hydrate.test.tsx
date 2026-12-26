import { afterEach, beforeEach, expect, it } from "vitest";
import { createFieldState, createForm, createTextRef, define, type SolidHeadlessForm } from "../index.js";
import { get, getAs, settle, typeText } from "./dom.js";
import { flush, hydrateLater, major, version } from "./solid.js";

// Solid 1.9 stops adopting server HTML once its delegated event handler has
// run anywhere on the page, and `onInput` in JSX puts that handler on the
// document. With only native listeners on the page it never runs, so a root
// can hydrate late. Solid 2 stops in a timer after the first hydration,
// whatever the listeners, so this holds for Solid 1 alone.
//
// This file must import no module that uses `onInput` or another delegated
// event in JSX, which is why it has an app of its own.

const Contact = define({ defaultValues: { name: "Ada" } });
type ContactForm = SolidHeadlessForm<{ name: string }, void>;

function App(props: { readonly onForm: (form: ContactForm) => void }) {
  const form = createForm(Contact);
  props.onForm(form);
  const name = form.field("name");
  const state = createFieldState(name);
  const textRef = createTextRef(name);
  const ref = (element: HTMLInputElement) => {
    textRef(element);
    element.addEventListener("input", () => name.setValue(element.value));
  };
  return (
    <form>
      <input ref={ref} name="name" value={state().value} />
      <p>{state().value}</p>
    </form>
  );
}

const html = `<form ${{ "2": "_hk=0", "1.9": 'data-hk="00"', "1.8": 'data-hk="0-0"' }[version]}><input name="name" value="Ada"><p>Ada</p></form>`;

let cleanUp: (() => void)[] = [];

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
});

afterEach(() => {
  for (const undo of cleanUp) undo();
  cleanUp = [];
});

function serve() {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  cleanUp.push(() => host.remove());
  return host;
}

async function start(host: HTMLElement) {
  const made: ContactForm[] = [];
  cleanUp.unshift(hydrateLater(() => <App onForm={(form) => made.push(form)} />, host));
  flush();
  // Later roots hydrate in a task of their own.
  await new Promise((resolve) => setTimeout(resolve));
  const [form] = made;
  if (!form) throw new Error("No form is mounted.");
  return form;
}

it.runIf(major === 1)("adopts a root and its typed text after another root was used, when no event is delegated", async () => {
  const [left, right] = [serve(), serve()];
  const first = await start(left);
  typeText(get(left, "input"), "Grace");
  await settle();
  expect(first.get().values).toEqual({ name: "Grace" });

  const served = get(right, "input");
  served.focus();
  typeText(served, "Ada!");
  served.setSelectionRange(1, 3, "backward");
  const second = await start(right);
  expect(get(right, "input")).toBe(served);
  expect(document.activeElement).toBe(served);
  expect([served.value, served.selectionStart, served.selectionEnd, served.selectionDirection]).toEqual(["Ada!", 1, 3, "backward"]);
  expect([second.get().values, getAs(right, "p", HTMLElement).textContent]).toEqual([{ name: "Ada!" }, "Ada!"]);

  typeText(served, "Lovelace");
  await settle();
  expect([first.get().values, second.get().values]).toEqual([{ name: "Grace" }, { name: "Lovelace" }]);
});
