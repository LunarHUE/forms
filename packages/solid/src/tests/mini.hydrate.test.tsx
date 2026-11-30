import { flush, hydrate } from "./solid.js";
import { expect, it, vi } from "vitest";
import { MiniApp, miniAppId, miniServerHtml } from "./mini-ssr-app.js";

/** Installs the `_$HY` global that `generateHydrationScript()` puts in a server page. */
function installHydrationGlobal(): void {
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
}

it("hydrates a /mini form's server markup, keeps its nodes and ids, and then updates", async () => {
  const host = document.createElement("div");
  host.innerHTML = miniServerHtml;
  document.body.append(host);
  const serverInputs = [...host.querySelectorAll("input")];
  installHydrationGlobal();
  // Solid reports a hydration key miss or an unclaimed server node on the console.
  const warn = vi.spyOn(console, "warn");
  const error = vi.spyOn(console, "error");

  const dispose = hydrate(() => <MiniApp />, host);
  flush();
  expect([...warn.mock.calls, ...error.mock.calls]).toEqual([]);

  const inputs = [...host.querySelectorAll("input")];
  inputs.forEach((input, index) => expect(input).toBe(serverInputs[index]));
  expect(inputs.map((input) => input.id)).toEqual([`${miniAppId}--q`, `${miniAppId}--page`]);
  expect(host.querySelector("form")?.noValidate).toBe(true);

  const [query] = inputs;
  if (!query) throw new Error("No query input.");
  query.value = " ";
  query.dispatchEvent(new Event("input", { bubbles: true }));
  query.dispatchEvent(new FocusEvent("blur"));
  flush();
  expect(query.getAttribute("aria-invalid")).toBe("true");
  expect(query.getAttribute("aria-describedby")).toBe(`${miniAppId}--q---error`);

  query.value = "caps";
  query.dispatchEvent(new Event("input", { bubbles: true }));
  host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
  expect(query.hasAttribute("aria-invalid")).toBe(false);
  expect(host.querySelector("output")?.textContent).toBe("succeeded");
  expect(query.value).toBe("caps");
  dispose();
  // Solid 1.9 looks up hydration keys in the whole document, so no markup stays behind.
  host.remove();
});
