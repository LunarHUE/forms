import { expect, it } from "vitest";
import { MaskApp, maskHtml } from "./mask-app.js";
import { renderToString } from "./solid.js";

it("renders the starting text unformatted, and no handlers", () => {
  expect(renderToString(() => <MaskApp />)).toBe(maskHtml);
});
