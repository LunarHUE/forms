import { expect, it } from "vitest";
import { type OrderForm, RowsApp, rowsHtml } from "./rows-app.js";
import { renderToString } from "./solid.js";

const empty = (form: OrderForm) => form.field("lines").setValue([]);

it("renders the rows the form started with, the same for each request", () => {
  expect(renderToString(() => <RowsApp onForm={empty} />)).toBe(rowsHtml);
  expect(renderToString(() => <RowsApp />)).toBe(rowsHtml);
});
