import { expect, it } from "vitest";
import { SelectionApp, selectionHtml } from "./selection-app.js";
import { major, renderToString } from "./solid.js";

it.skipIf(major !== 2)("matches the hydration fixture", () => {
  expect(renderToString(() => <SelectionApp />)).toBe(selectionHtml);
});

it("renders the first state of a field and the status, also after a change", () => {
  const html = renderToString(() => <SelectionApp />);
  for (const text of ["36", "Ada", "idle"]) expect(html).toContain(`>${text}<`);
  expect(renderToString(() => <SelectionApp onForm={(form) => {
    form.field("name").setValue("Grace");
    void form.submit();
  }} />)).toBe(html);
});
