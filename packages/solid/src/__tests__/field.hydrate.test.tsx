import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { get, getAs, settle, typeText } from "./dom.js";
import { type ContactForm, FieldApp, fieldHtml } from "./field-app.js";
import { flush, hydrate } from "./solid.js";

// `form.Field` on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = fieldHtml;
  document.body.append(host);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

const controls = () => [...host.querySelectorAll("input, textarea")];

async function hydrateApp() {
  const served = controls();
  let form: ContactForm | undefined;
  dispose = hydrate(() => <FieldApp onForm={(made) => { form = made; }} />, host);
  flush();
  await settle();
  if (!form) throw new Error("No form is mounted.");
  expect(controls()).toEqual(served);
  return form;
}

describe("hydration", () => {
  it("adopts the controls, writes nothing and follows edits", async () => {
    const form = await hydrateApp();
    expect(form.get().values).toEqual({ name: "Ada", bio: "Math", agree: true });
    typeText(get(host, ".name"), "Grace");
    get(host, ".agree").click();
    await settle();
    expect(form.get().values).toEqual({ name: "Grace", bio: "Math", agree: false });
    form.reset();
    await settle();
    expect([get(host, ".name").value, get(host, ".agree").checked]).toEqual(["Ada", true]);
  });

  it("keeps text typed before, whether the props were made in the body or in the spread", async () => {
    const name = get(host, ".name");
    name.focus();
    name.value = "Ada!";
    name.setSelectionRange(1, 2, "backward");
    get(host, ".nickname").value = "Ace";
    getAs(host, "textarea", HTMLTextAreaElement).value = "Math!";
    const form = await hydrateApp();
    expect(form.get().values).toEqual({ name: "Ada!", nickname: "Ace", bio: "Math!", agree: true });
    expect([name.value, name.selectionStart, name.selectionEnd, document.activeElement]).toEqual(["Ada!", 1, 2, name]);
  });
});
