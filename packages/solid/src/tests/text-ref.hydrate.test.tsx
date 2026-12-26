import { afterEach, beforeEach, expect, it } from "vitest";
import { App, appHtml, type ContactForm } from "./define-app.js";
import { get, getAs, settle, typeText } from "./dom.js";
import { flush, hydrate, hydrateLater } from "./solid.js";

// `createTextRef` on the server's markup of a standalone form. dom.js fails a
// test in which Solid reports a hydration mismatch.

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
  host.innerHTML = appHtml;
  document.body.append(host);
  cleanUp.push(() => host.remove());
  return host;
}

/** What a user does before the page's script runs: no event reaches Solid. */
function typeEarly(host: HTMLElement, text: string) {
  const element = get(host, "input");
  element.focus();
  element.value = text;
  element.setSelectionRange(1, 2, "backward");
}

/** Hydrates `host` without waiting for the typed text to be saved. */
function start(host: HTMLElement, onForm?: (form: ContactForm) => void, run = hydrate) {
  let form: ContactForm | undefined;
  const dispose = run(
    () => (
      <App
        onForm={(made) => {
          form = made;
          onForm?.(made);
        }}
      />
    ),
    host,
  );
  cleanUp.unshift(dispose);
  if (!form) throw new Error("No form is mounted.");
  return { form, dispose };
}

async function hydrateApp(host: HTMLElement, onForm?: (form: ContactForm) => void) {
  const served = get(host, "input");
  const app = start(host, onForm);
  flush();
  await settle();
  expect(get(host, "input")).toBe(served);
  return app;
}

const name = (form: ContactForm) => form.field("name").get();
const shown = (host: HTMLElement) => getAs(host, "p", HTMLElement).textContent;
const caret = (host: HTMLElement) => {
  const element = get(host, "input");
  return [element.value, element.selectionStart, element.selectionEnd, element.selectionDirection, document.activeElement === element];
};

it("saves text typed before hydration and leaves the element alone", async () => {
  const host = serve();
  typeEarly(host, "Ada!");
  const { form } = await hydrateApp(host);
  expect(name(form)).toMatchObject({ value: "Ada!", dirty: true });
  expect(shown(host)).toBe("edited Ada!");
  expect(caret(host)).toEqual(["Ada!", 1, 2, "backward", true]);
  form.field("email").setValue("ada@home");
  await settle();
  expect(caret(host)).toEqual(["Ada!", 1, 2, "backward", true]);
  typeText(get(host, "input"), "Ada!?");
  expect(name(form).value).toBe("Ada!?");
  form.reset();
  await settle();
  expect(get(host, "input").value).toBe("Ada");
});

it("saves an emptied input", async () => {
  const host = serve();
  typeEarly(host, "");
  const { form } = await hydrateApp(host);
  expect([name(form).value, get(host, "input").value]).toEqual(["", ""]);
});

it("writes nothing for an input nobody typed in", async () => {
  let writes = 0;
  const { form } = await hydrateApp(serve(), (made) => made.subscribe(() => writes++));
  expect([writes, name(form)]).toEqual([0, { value: "Ada", dirty: false, touched: false, errors: [] }]);
});

it("drops the typed text when the field changed during hydration or right after", async () => {
  const during = serve();
  typeEarly(during, "Ada!");
  const first = await hydrateApp(during, (form) => form.field("name").setValue("Grace"));
  expect([name(first.form).value, get(during, "input").value]).toEqual(["Grace", "Grace"]);

  const after = serve();
  typeEarly(after, "Ada!");
  const second = start(after);
  second.form.field("name").setValue("Grace");
  await settle();
  await settle();
  expect([name(second.form).value, get(after, "input").value]).toEqual(["Grace", "Grace"]);
});

it("writes nothing when it is disposed before the text is saved", async () => {
  const host = serve();
  typeEarly(host, "Ada!");
  const { form, dispose } = start(host);
  dispose();
  await settle();
  expect(name(form).value).toBe("Ada");
});

it("saves the text of each root in its own form, though they hydrate apart", async () => {
  const [left, right] = [serve(), serve()];
  typeEarly(left, "Ada!");
  typeEarly(right, "Ada?");
  const first = await hydrateApp(left);
  expect([name(first.form).value, get(right, "input").value]).toEqual(["Ada!", "Ada?"]);
  const second = await hydrateApp(right);
  expect([name(first.form).value, name(second.form).value]).toEqual(["Ada!", "Ada?"]);
  expect(caret(right)).toEqual(["Ada?", 1, 2, "backward", true]);
  first.dispose();
  typeText(get(right, "input"), "Lovelace");
  expect([name(first.form).value, name(second.form).value]).toEqual(["Ada!", "Lovelace"]);
});

// Once Solid 1.9 has handled an event anywhere on the page, it renders a later
// root anew. Text typed there goes with its element, which no ref can prevent.
it("shows what the form has in a root that hydrates after another was used", async () => {
  const [left, right] = [serve(), serve()];
  const first = await hydrateApp(left);
  typeText(get(left, "input"), "Grace");
  typeEarly(right, "Ada!");
  const served = get(right, "input");
  const { form } = start(right, undefined, hydrateLater);
  await settle();
  await settle();
  expect(right.querySelectorAll("input")).toHaveLength(1);
  const adopted = get(right, "input") === served;
  expect([name(form).value, get(right, "input").value]).toEqual(adopted ? ["Ada!", "Ada!"] : ["Ada", "Ada"]);
  typeText(get(right, "input"), "Hopper");
  await settle();
  expect([name(first.form).value, name(form).value, shown(right)]).toEqual(["Grace", "Hopper", "edited Hopper"]);
});
