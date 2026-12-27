import { expect, it } from "vitest";
import { renderToString } from "./solid.js";
import { createStorage, createStore, NameApp, nameHtml } from "./store-features-app.js";

it("renders the store's values and starts nothing", () => {
  const store = createStore({ name: "Ada", city: "London" });
  const storage = createStorage({ name: "Draft" });
  expect(renderToString(() => <NameApp store={store.binding} storage={storage} />)).toBe(nameHtml);
  expect(store.listeners.size).toBe(0);
  expect(storage.reads).toEqual([]);
});
