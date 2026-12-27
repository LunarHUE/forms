import { handleFormData } from "@lunarhue/forms-core/native";
import { createMemo, createSignal, createUniqueId, For } from "solid-js";
import { parseFilters, toSearchParams } from "./filters.js";
import { categories, findProducts, sizes } from "./products.js";

export function Example() {
  const id = createUniqueId();
  // The inputs are uncontrolled, so they only need the filters the page loaded with.
  const initial = parseFilters(new URLSearchParams(window.location.search));
  const [filters, setFilters] = createSignal(initial);
  const products = createMemo(() => findProducts(filters()));

  const applyFilters = handleFormData((data) => {
    const next = parseFilters(data);
    window.history.replaceState(null, "", `?${toSearchParams(next)}`);
    setFilters(next);
  });

  return (
    <>
      <form aria-label="Product filters" onSubmit={applyFilters}>
        <label for={`${id}-category`}>Category</label>
        <select id={`${id}-category`} name="category">
          <option value="">All</option>
          <For each={categories}>
            {(category) => <option value={category} defaultSelected={category === initial.category}>{category}</option>}
          </For>
        </select>

        <fieldset>
          <legend>Sizes</legend>
          <For each={sizes}>
            {(size) => (
              <label>
                <input type="checkbox" name="sizes" value={size} defaultChecked={initial.sizes.includes(size)} /> {size}
              </label>
            )}
          </For>
        </fieldset>

        <label for={`${id}-price`}>Maximum price in dollars</label>
        <input id={`${id}-price`} name="maxPrice" type="number" min="0" defaultValue={initial.maxPrice} />

        <label>
          <input type="checkbox" name="inStock" defaultChecked={initial.inStock} /> In stock only
        </label>

        <button type="submit">Apply filters</button>
        <a href="?">Clear filters</a>
      </form>
      <p role="status">Products found: {products().length}</p>
      <ul>
        <For each={products()}>{(product) => <li>{product.name}, ${product.price}</li>}</For>
      </ul>
    </>
  );
}
