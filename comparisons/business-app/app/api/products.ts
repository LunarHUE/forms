import type { Product, ProductData } from "../models/product";
import { respond, type Result } from "./respond";

let products: readonly Product[] = [
  { id: "pro_1", name: "Oak shelf", sku: "SHELF-OAK", description: "", unit: "each", price: 8_500 },
  { id: "pro_2", name: "Fitting and installation", sku: "FIT-HR", description: "", unit: "hour", price: 6_250 },
  { id: "pro_3", name: "Skirting board", sku: "SKIRT-90", description: "", unit: "metre", price: 1_199 },
];

export const getProducts = async () => products;

/** Refuses a SKU that another product has, such as SHELF-OAK. */
export async function createProduct(data: ProductData): Promise<Result<Product, "sku">> {
  await respond(undefined);
  if (products.some(({ sku }) => sku === data.sku)) {
    return { ok: false, field: "sku", message: "Another product uses this SKU" };
  }
  const product = { id: `pro_${products.length + 1}`, ...data };
  products = [...products, product];
  return { ok: true, data: product };
}
