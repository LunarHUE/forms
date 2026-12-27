import { expect, it } from "vitest";
import { renderToString } from "./solid.js";
import { PostApp, postHtml } from "./textarea-app.js";

it("renders the field's text in the textarea", () => {
  expect(renderToString(() => <PostApp />)).toBe(postHtml);
});
