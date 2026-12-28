import { expect, it, vi } from "vitest";
import { flush, hydrate } from "./solid.js";
import { createStorage, createStore, NameApp, nameHtml } from "./store-features-app.js";

it("hydrates the store's values, then restores the draft and sends it to the store", async () => {
  const host = document.createElement("div");
  host.innerHTML = nameHtml;
  document.body.append(host);
  const output = host.querySelector("output");
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  const warn = vi.spyOn(console, "warn");
  const error = vi.spyOn(console, "error");
  const store = createStore({ name: "Ada", city: "London" });

  const dispose = hydrate(() => <NameApp store={store.binding} storage={createStorage({ name: "Draft" })} />, host);
  flush();
  await Promise.resolve();
  flush();
  expect([...warn.mock.calls, ...error.mock.calls]).toEqual([]);
  expect(host.querySelector("output")).toBe(output);
  expect(output?.textContent).toBe("Draft");
  expect(store.sent).toEqual([{ name: "Draft", city: "London" }]);

  dispose();
  expect(store.listeners.size).toBe(0);
  host.remove();
});
