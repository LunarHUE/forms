import { expect, it } from "vitest";
import { IdsApp, idsHtml } from "./field-ids-app.js";
import { renderToString } from "./solid.js";

it("renders ids that differ between forms, rows and two controls of one field", () => {
  const html = renderToString(() => <IdsApp />);
  expect(html).toBe(idsHtml);
  const ids = [...html.matchAll(/ id="([^"]*)"/g)].map(([, id]) => id);
  // A control and its description for each of four fields in two forms.
  expect([ids.length, new Set(ids).size]).toEqual([16, 16]);
});
