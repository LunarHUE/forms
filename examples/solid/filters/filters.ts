import { checkbox, integer, multiple, parseForm, type Reader } from "@lunarhue/forms-core/native";
import { categories, sizes as availableSizes } from "./products.js";

/** Anything but a known category, such as an edited URL, means all of them. */
const readCategory: Reader<(typeof categories)[number] | undefined> = (data, key) => {
  const value = data.get(key);
  return categories.find((name) => name === value);
};

const readSizes = multiple();
const knownSizes: Reader<string[]> = (data, key) => {
  const selected = readSizes(data, key);
  return availableSizes.filter((size) => selected.includes(size));
};

/** Reads the submitted form and the URL's query with the same rules. */
export const parseFilters = parseForm({
  category: readCategory,
  sizes: knownSizes,
  maxPrice: integer(),
  inStock: checkbox(),
});

export type Filters = ReturnType<typeof parseFilters>;

/** Writes only the filters in use, under the names that `parseFilters` reads. */
export function toSearchParams({ category, sizes, maxPrice, inStock }: Filters) {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  for (const size of sizes) params.append("sizes", size);
  if (maxPrice !== undefined) params.set("maxPrice", String(maxPrice));
  if (inStock) params.set("inStock", "on");
  return params;
}
