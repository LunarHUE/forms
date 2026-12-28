import { expect, it } from "vitest";
import { renderToString } from "./solid.js";
import { answers, type SignupForm, TimedApp, timedHtml } from "./timed-app.js";

it("renders a field as idle", () => {
  expect(renderToString(() => <TimedApp />)).toBe(timedHtml);
  expect(answers).toEqual([]);
});

it("renders the state the form started with, even if a check has started since", async () => {
  let form: SignupForm | undefined;
  const html = renderToString(() => <TimedApp onForm={(made) => {
    form = made;
    made.field("name").setValue("Ada");
    expect(made.field("name").pending.get()).toBe(true);
  }} />);
  expect(html).toBe(timedHtml);
  // Solid 1 defers cleanup until after renderToString returns.
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect([answers.length, form?.field("name").pending.get()]).toEqual([1, false]);
});
