import * as v from "valibot";
import { optionalText, requiredText } from "./common";
import { centsToText, parseCents } from "./money";
import { money, parseQuantity, quantity } from "./numbers";
import type { Product } from "./product";

export const taxRateOptions = [
  { value: "0", label: "No tax" },
  { value: "5", label: "5%" },
  { value: "20", label: "20%" },
] as const;

export const lineSchema = v.object({
  /** Empty for a line that isn't a product. */
  productId: v.string(),
  description: requiredText("Enter a description"),
  quantity,
  price: money,
});

const taxRate = v.picklist(["0", "5", "20"]);

/** What an invoice and a quote have in common. */
export const documentEntries = {
  customerId: v.pipe(v.string(), v.nonEmpty("Choose a customer")),
  taxRate,
  lines: v.pipe(v.array(lineSchema), v.nonEmpty("Add at least one line")),
  notes: optionalText,
};

/** What a line's fields hold. `quantity` and `price` are text. */
export type LineValues = v.InferInput<typeof lineSchema>;
export type LineData = v.InferOutput<typeof lineSchema>;
export type TaxRate = v.InferOutput<typeof taxRate>;

export const emptyLine: LineValues = { productId: "", description: "", quantity: "1", price: "" };

/** What choosing a product writes into its line. */
export const productLine = ({ name, price }: Product) => ({ description: name, price: centsToText(price) });

/** A line counts as zero until its quantity and price are both valid. */
export const lineCents = (line: Pick<LineValues, "quantity" | "price">) =>
  parseQuantity(line.quantity) * parseCents(line.price) || 0;

function addTax(subtotalCents: number, rate: TaxRate) {
  const taxCents = Math.round((subtotalCents * Number(rate)) / 100);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}

/** Totals for what is in the fields, valid or not. */
export const documentTotals = (lines: readonly LineValues[], rate: TaxRate) =>
  addTax(lines.reduce((sum, line) => sum + lineCents(line), 0), rate);

/** The server's own total, from parsed lines. */
export const savedTotals = (lines: readonly LineData[], rate: TaxRate) =>
  addTax(lines.reduce((sum, line) => sum + line.quantity * line.price, 0), rate);
