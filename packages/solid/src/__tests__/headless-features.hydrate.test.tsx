import { expect, it, vi } from "vitest";
import { GreetingApp, greetingHtml } from "./headless-features-app.js";
import { flush, hydrate } from "./solid.js";

it("hydrates the server's markup, then connects and shows what the resource writes", async () => {
  const host = document.createElement("div");
  host.innerHTML = greetingHtml;
  document.body.append(host);
  const output = host.querySelector("output");
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  // Solid reports a hydration key miss or an unclaimed server node on the console.
  const warn = vi.spyOn(console, "warn");
  const error = vi.spyOn(console, "error");
  const log: string[] = [];

  const dispose = hydrate(() => <GreetingApp log={log} />, host);
  flush();
  await Promise.resolve();
  flush();
  expect([...warn.mock.calls, ...error.mock.calls]).toEqual([]);
  expect(log).toEqual(["setup", "start"]);
  expect(host.querySelector("output")).toBe(output);
  expect(output?.textContent).toBe("Grace");

  dispose();
  expect(log).toEqual(["setup", "start", "stop", "cleanup"]);
  // Solid 1.9 looks up hydration keys in the whole document, so no markup stays behind.
  host.remove();
});
