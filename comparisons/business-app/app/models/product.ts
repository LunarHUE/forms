import * as v from "valibot";
import { optionalText, requiredText } from "./common";
import { money } from "./numbers";

export const unitOptions = [
  { value: "each", label: "Each" },
  { value: "hour", label: "Hour" },
  { value: "metre", label: "Metre" },
] as const;

export const productSchema = v.object({
  name: requiredText("Enter a product name"),
  sku: v.pipe(requiredText("Enter a SKU"), v.regex(/^[A-Z0-9-]+$/, "Use capital letters, numbers and dashes")),
  description: optionalText,
  unit: v.picklist(["each", "hour", "metre"]),
  price: money,
});

/** What the fields hold. `price` is text. */
export type ProductValues = v.InferInput<typeof productSchema>;
/** What the API takes. `price` is in cents. */
export type ProductData = v.InferOutput<typeof productSchema>;

export interface Product extends ProductData {
  readonly id: string;
}

export const emptyProduct: ProductValues = { name: "", sku: "", description: "", unit: "each", price: "" };
