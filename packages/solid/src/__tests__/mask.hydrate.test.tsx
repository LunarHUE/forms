import { afterEach, beforeEach, expect, it } from "vitest";
import { get, getAs, settle, typeText } from "./dom.js";
import { MaskApp, type MaskForm, maskHtml } from "./mask-app.js";
import { flush, hydrate } from "./solid.js";

// Masked fields on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = maskHtml;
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
  let form: MaskForm | undefined;
  dispose = hydrate(() => <MaskApp onForm={(made) => { form = made; }} />, host);
  flush();
  await settle();
  if (!form) throw new Error("No form is mounted.");
  expect(controls()).toEqual(served);
  return form;
}

it("doesn't format the starting text", async () => {
  const form = await hydrateApp();
  expect([get(host, ".code").value, form.field("code").get()]).toMatchObject(["1x", { value: "1x", dirty: false }]);
  typeText(get(host, ".code"), "1234");
  await settle();
  expect([get(host, ".code").value, form.field("code").get().value]).toEqual(["12-34", "12-34"]);
});

it("formats text typed before, and keeps the caret and the focus", async () => {
  const input = get(host, ".code");
  input.focus();
  input.value = "1234";
  input.setSelectionRange(3, 4, "backward");
  get(host, ".row").value = "567";
  get(host, ".bound").value = "890";
  get(host, ".plain").value = "1x";
  getAs(host, "textarea", HTMLTextAreaElement).value = "abc";
  const form = await hydrateApp();
  expect(form.get().values).toMatchObject({ code: "12-34", rows: [{ id: 1, code: "56-7" }], home: { zip: "89-0" }, plain: "1x", note: "ABC" });
  expect([".code", ".row", ".bound", ".plain"].map((name) => get(host, name).value)).toEqual(["12-34", "56-7", "89-0", "1x"]);
  expect(getAs(host, "textarea", HTMLTextAreaElement).value).toBe("ABC");
  expect([input.selectionStart, input.selectionEnd, input.selectionDirection, document.activeElement]).toEqual([4, 5, "backward", input]);
});

it("restores the control when typed text is formatted to what the field already had", async () => {
  const input = get(host, ".bound");
  input.value = "abc";
  const form = await hydrateApp();
  expect([input.value, form.field("home").field("zip").get()]).toMatchObject(["", { value: "", dirty: false }]);
});
