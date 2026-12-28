import { expect, it } from "vitest";
import { FieldApp, fieldHtml } from "./field-app.js";
import { renderToString } from "./solid.js";

it("renders the first values, and no handlers or refs", () => {
  expect(renderToString(() => <FieldApp />)).toBe(fieldHtml);
});
