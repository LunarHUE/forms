import { expect, it } from "vitest";
import { renderToString } from "./solid.js";
import { answers, type SignupForm, TimedApp, timedHtml } from "./timed-app.js";

it("renders a field as idle", () => {
  expect(renderToString(() => <TimedApp />)).toBe(timedHtml);
  expect(answers).toEqual([]);
});

it("renders the state the form started with, even if a check has started since", () => {
  let form: SignupForm | undefined;
  const html = renderToString(() => <TimedApp onForm={(made) => {
    form = made;
    made.field("name").setValue("Ada");
  }} />);
  expect(html).toBe(timedHtml);
  // The render is over, which disposed the form.
  expect([answers.length, form?.field("name").pending.get()]).toEqual([1, false]);
});
