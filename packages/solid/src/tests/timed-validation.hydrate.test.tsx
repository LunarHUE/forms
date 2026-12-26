import { afterEach, beforeEach, expect, it } from "vitest";
import { getAs, settle } from "./dom.js";
import { flush, hydrate } from "./solid.js";
import { answers, type SignupForm, TimedApp, timedHtml } from "./timed-app.js";

// `createFieldPending` on the server's markup. dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  answers.length = 0;
  host = document.createElement("div");
  host.innerHTML = timedHtml;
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

async function hydrateApp(onForm: (form: SignupForm) => void) {
  const served = getAs(host, "p", HTMLElement);
  dispose = hydrate(() => <TimedApp onForm={onForm} />, host);
  flush();
  await settle();
  expect(getAs(host, "p", HTMLElement)).toBe(served);
}

async function answerAll() {
  for (const answer of answers) answer();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
}

it("adopts the server's markup and follows the checks", async () => {
  let form: SignupForm | undefined;
  await hydrateApp((made) => (form = made));
  expect(shown()).toBe("idle");
  form?.field("name").setValue("Ada");
  await settle();
  expect(shown()).toBe("checking");
  await answerAll();
  expect(shown()).toBe("idle");
});

it("shows a check that started before the field hydrated", async () => {
  await hydrateApp((form) => form.field("name").setValue("Ada"));
  expect(shown()).toBe("checking");
  await answerAll();
  expect(shown()).toBe("idle");
});
