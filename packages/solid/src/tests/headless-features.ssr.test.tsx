import { expect, it } from "vitest";
import { GreetingApp, greetingHtml } from "./headless-features-app.js";
import { renderToString } from "./solid.js";

it("runs a form's setups on the server but starts no resource", async () => {
  const log: string[] = [];
  expect(renderToString(() => <GreetingApp log={log} />)).toBe(greetingHtml);
  // An effect that ran late would have started it by now.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect(log[0]).toBe("setup");
  expect(log).not.toContain("start");
  expect(log).not.toContain("stop");
});
