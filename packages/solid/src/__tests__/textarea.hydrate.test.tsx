import { afterEach, beforeEach, expect, it } from "vitest";
import { getAs, settle, typeText } from "./dom.js";
import { flush, hydrate, major } from "./solid.js";
import { PostApp, type PostForm, postHtml } from "./textarea-app.js";

// `createTextRef` on a textarea of the server's markup. dom.js fails a test in which Solid reports a mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = postHtml;
  document.body.append(host);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

const area = () => getAs(host, "textarea", HTMLTextAreaElement);

async function hydrateApp() {
  let form: PostForm | undefined;
  dispose = hydrate(() => <PostApp onForm={(made) => { form = made; }} />, host);
  flush();
  await settle();
  if (!form) throw new Error("No form is mounted.");
  return form;
}

it("saves text typed before hydration and leaves the textarea alone", async () => {
  const served = area();
  served.focus();
  served.value = "Dear Grace";
  served.setSelectionRange(1, 2, "backward");
  const form = await hydrateApp();
  expect(form.field("body").get()).toMatchObject({ value: "Dear Grace", dirty: true });
  expect([area(), document.activeElement]).toEqual([served, served]);
  expect([served.value, served.selectionStart, served.selectionEnd, served.selectionDirection]).toEqual(["Dear Grace", 1, 2, "backward"]);
  typeText(served, "Dear all");
  await settle();
  expect(form.get().values).toEqual({ body: "Dear all" });
  form.reset();
  await settle();
  expect(served.value).toBe("Dear Ada");
});

it("shows the field's text in a textarea nobody typed in, and writes nothing", async () => {
  const form = await hydrateApp();
  expect(area().value).toBe("Dear Ada");
  expect(form.field("body").get()).toMatchObject({ value: "Dear Ada", dirty: false });
});

// Solid 1 serves it empty, so there is nothing to clear before it hydrates.
it.runIf(major === 2)("saves an emptied textarea", async () => {
  area().value = "";
  const form = await hydrateApp();
  expect([form.get().values, area().value]).toEqual([{ body: "" }, ""]);
});
