import { handleFormData } from "@lunarhue/forms-core/native";
import { useId, useState } from "react";
import { parseFilters, toSearchParams } from "./filters.js";
import { categories, findProducts, sizes } from "./products.js";

export function Example() {
  const id = useId();
  const [filters, setFilters] = useState(() => parseFilters(new URLSearchParams(window.location.search)));
  const products = findProducts(filters);

  const applyFilters = handleFormData((data) => {
    const next = parseFilters(data);
    window.history.replaceState(null, "", `?${toSearchParams(next)}`);
    setFilters(next);
  });

  return (
    <>
      <form aria-label="Product filters" onSubmit={applyFilters}>
        <label htmlFor={`${id}-category`}>Category</label>
        <select id={`${id}-category`} name="category" defaultValue={filters.category}>
          <option value="">All</option>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select>

        <fieldset>
          <legend>Sizes</legend>
          {sizes.map((size) => (
            <label key={size}>
              <input type="checkbox" name="sizes" value={size} defaultChecked={filters.sizes.includes(size)} /> {size}
            </label>
          ))}
        </fieldset>

        <label htmlFor={`${id}-price`}>Maximum price in dollars</label>
        <input id={`${id}-price`} name="maxPrice" type="number" min="0" defaultValue={filters.maxPrice} />

        <label>
          <input type="checkbox" name="inStock" defaultChecked={filters.inStock} /> In stock only
        </label>

        <button type="submit">Apply filters</button>
        <a href="?">Clear filters</a>
      </form>
      <p role="status">Products found: {products.length}</p>
      <ul>
        {products.map(({ name, price }) => <li key={name}>{name}, ${price}</li>)}
      </ul>
    </>
  );
}
