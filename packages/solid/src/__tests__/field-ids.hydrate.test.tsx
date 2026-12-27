import { afterEach, beforeEach, expect, it } from "vitest";
import { settle } from "./dom.js";
import { IdsApp, idsHtml, type TeamForm } from "./field-ids-app.js";
import { flush, hydrate } from "./solid.js";

// dom.js fails a test in which Solid reports a hydration mismatch.

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = idsHtml;
  document.body.append(host);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
});

const inputs = () => [...host.querySelectorAll("input")];
const description = (input: Element | undefined) =>
  input?.getAttribute("aria-describedby")?.split(" ").map((id) => document.getElementById(id)?.textContent);

it("keeps the server's ids, also on a row that moves, and gives a new row others", async () => {
  const served = inputs().map((input) => [input, input.id]);
  const forms: TeamForm[] = [];
  dispose = hydrate(() => <IdsApp onForm={(form) => { forms.push(form); }} />, host);
  flush();
  await settle();
  expect(served).toHaveLength(8);
  expect(inputs().map((input) => [input, input.id])).toEqual(served);
  expect(inputs().map((input) => input.labels?.length)).toEqual(Array.from({ length: 8 }, () => 1));

  const members = forms[0]?.rows("members");
  const [first] = members?.get().rows ?? [];
  if (!members || !first) throw new Error("No rows.");
  members.move(first, 1);
  members.append({ id: 3, email: "c" });
  await settle();
  members.field(first, "email").setErrors({ message: "Taken" });
  await settle();
  const [, , second, moved, added] = inputs();
  expect([[second, second?.id], [moved, moved?.id]]).toEqual([served[3], served[2]]);
  expect([second, moved, added].map(description)).toEqual([["email"], ["email", "Taken"], ["email"]]);
  const ids = [...host.querySelectorAll("[id]")].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
});
