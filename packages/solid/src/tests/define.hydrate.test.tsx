import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App, appHtml, type ContactForm } from "./define-app.js";
import { get, getAs, settle, typeText } from "./dom.js";
import { flush, hydrate } from "./solid.js";

// `createFieldState` on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  host = document.createElement("div");
  host.innerHTML = appHtml;
  document.body.append(host);
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

const shown = () => getAs(host, "p", HTMLElement).textContent;

async function hydrateApp(onForm: (form: ContactForm) => void) {
  const served = [...host.querySelectorAll("form, input, p")];
  dispose = hydrate(() => <App onForm={onForm} />, host);
  flush();
  await settle();
  const now = [...host.querySelectorAll("form, input, p")];
  expect(now.length === served.length && now.every((element, index) => element === served[index])).toBe(true);
}

it("adopts the server's markup and follows edits", async () => {
  let form: ContactForm | undefined;
  await hydrateApp((made) => (form = made));
  expect(shown()).toBe("Ada");
  typeText(get(host, "input"), "Grace");
  await settle();
  expect(shown()).toBe("edited Grace");
  form?.reset();
  await settle();
  expect([shown(), get(host, "input").value]).toEqual(["Ada", "Ada"]);
});

it("shows an edit made before the field hydrated", async () => {
  await hydrateApp((form) => form.field("name").setValue("Grace"));
  expect([shown(), get(host, "input").value]).toEqual(["edited Grace", "Grace"]);
});

it("stops when disposed", async () => {
  const stop = vi.fn<() => void>();
  let form: ContactForm | undefined;
  await hydrateApp((made) => {
    form = made;
    const name = made.field("name");
    const subscribe = name.subscribe;
    Object.assign(name, {
      subscribe: (listener: () => void) => {
        const end = subscribe(listener);
        return () => {
          stop();
          end();
        };
      },
    });
  });
  expect(stop).not.toHaveBeenCalled();
  dispose?.();
  dispose = undefined;
  expect(stop).toHaveBeenCalledTimes(1);
  expect(() => form?.field("name").setValue("Grace")).not.toThrow();
});
