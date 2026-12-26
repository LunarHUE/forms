import { expect, it } from "vitest";
import { App, type ContactForm } from "./define-app.js";
import { renderToString } from "./solid.js";

it("renders the definition's values and starts nothing", () => {
  let form: ContactForm | undefined;
  const html = renderToString(() => <App onForm={(made) => (form = made)} />);
  expect(html).toContain('value="Ada"');
  expect(html).toContain("idle");
  expect(form?.status()).toEqual({ status: "idle" });
});
