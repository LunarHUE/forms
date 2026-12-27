import { expect, it, vi } from "vitest";
import { GreetingApp, greetingHtml, RosterApp, rosterHtml, type RosterForm } from "./headless-features-app.js";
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

it("renders keyed rows with their labels, and starts no resource or submission", async () => {
  const log: string[] = [];
  const onSubmit = vi.fn<() => Promise<string>>();
  const forms: RosterForm[] = [];
  const render = () => renderToString(() => <RosterApp log={log} onForm={(form) => forms.push(form)} onLive={() => {}} onSubmit={onSubmit} />);
  expect(render()).toBe(rosterHtml);
  // Each request has a form of its own, whose row ids start over.
  const [first] = forms;
  first?.field("people").setValue([]);
  expect(render()).toBe(rosterHtml);
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect(log.filter((entry) => entry === "setup")).toHaveLength(2);
  expect(log).not.toContain("start");
  expect(onSubmit).not.toHaveBeenCalled();
});
