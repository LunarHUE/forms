import { expect, it } from "vitest";
import { renderToString } from "./solid.js";
import { type NoteForm, StatusApp, statusHtml } from "./status-app.js";

it("renders a form as idle, even if a submission has started since", () => {
  expect(renderToString(() => <StatusApp />)).toBe(statusHtml);
  let form: NoteForm | undefined;
  const html = renderToString(() => <StatusApp onForm={(made) => { form = made; void made.submit(); }} />);
  expect(html).toBe(statusHtml);
  expect(form?.status()).toEqual({ status: "idle" });
});
