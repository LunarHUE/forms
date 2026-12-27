// Write a reader for a type of your own. A reader is a function of the data and
// the entry's name, and its return type becomes the property's type.
import { parseForm, text, type Reader } from "@lunarhue/forms-core/native";

/** One of `options`, or `fallback` when the entry is missing or something else. */
const oneOf =
  <const Option extends string>(options: readonly Option[], fallback: NoInfer<Option>): Reader<Option> =>
  (data, key) => {
    const value = data.get(key);
    return options.find((option) => option === value) ?? fallback;
  };

// `sort` has the type "newest" | "price" | "rating".
export const parseSearch = parseForm({
  q: text(),
  sort: oneOf(["newest", "price", "rating"], "newest"),
});
