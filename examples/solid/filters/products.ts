import type { Filters } from "./filters.js";

export const categories = ["jackets", "shirts", "shoes"] as const;
export const sizes = ["S", "M", "L"] as const;

const products = [
  { name: "Rain shell", category: "jackets", sizes: ["S", "M", "L"], price: 140, inStock: true },
  { name: "Down jacket", category: "jackets", sizes: ["M", "L"], price: 220, inStock: false },
  { name: "Oxford shirt", category: "shirts", sizes: ["S", "M"], price: 65, inStock: true },
  { name: "Linen shirt", category: "shirts", sizes: ["L"], price: 80, inStock: false },
  { name: "Trail shoes", category: "shoes", sizes: ["S", "M", "L"], price: 120, inStock: true },
];

export function findProducts(filters: Filters) {
  return products.filter(
    (product) =>
      (filters.category === undefined || product.category === filters.category) &&
      (filters.sizes.length === 0 || filters.sizes.some((size) => product.sizes.includes(size))) &&
      (filters.maxPrice === undefined || product.price <= filters.maxPrice) &&
      (!filters.inStock || product.inStock),
  );
}
