import { afterEach, beforeEach, expect, it } from "vitest";
import { getAs, settle } from "./dom.js";
import { flush, hydrate } from "./solid.js";
import { type NoteForm, saves, StatusApp, statusHtml } from "./status-app.js";

// `form.status` on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  saves.length = 0;
  host = document.createElement("div");
  host.innerHTML = statusHtml;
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

/** Hydrates the page and returns its form. `onForm` runs in the component body. */
async function hydrateApp(onForm: (form: NoteForm) => void = () => {}) {
  const served = getAs(host, "p", HTMLElement);
  let form: NoteForm | undefined;
  dispose = hydrate(() => <StatusApp onForm={(made) => { form = made; onForm(made); }} />, host);
  flush();
  await settle();
  expect(getAs(host, "p", HTMLElement)).toBe(served);
  if (!form) throw new Error("No form was made.");
  return form;
}

async function save() {
  for (const done of saves) done("saved");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
}

it("adopts the server's markup and follows a submission", async () => {
  const form = await hydrateApp();
  expect(shown()).toBe("idle");
  void form.submit();
  await settle();
  expect(shown()).toBe("submitting");
  await save();
  expect(shown()).toBe("succeeded");
});

it("shows a submission that started before the page hydrated", async () => {
  let early: Promise<unknown> | undefined;
  const form = await hydrateApp((made) => { early = made.submit(); });
  expect(form.status().status).toBe("submitting");
  expect(shown()).toBe("submitting");
  await save();
  expect(shown()).toBe("succeeded");
  expect(await early).toMatchObject({ status: "succeeded" });
});
