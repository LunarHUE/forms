import { expect, it } from "vitest";
import { App, appHtml, type ContactForm } from "./define-app.js";
import { renderToString } from "./solid.js";

it("renders the definition's values and starts nothing", () => {
  let form: ContactForm | undefined;
  const html = renderToString(() => <App onForm={(made) => (form = made)} />);
  expect(html).toBe(appHtml);
  expect(form?.status()).toEqual({ status: "idle" });
});
