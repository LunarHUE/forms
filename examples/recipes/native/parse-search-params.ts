// Read typed filters from a URL. The readers that parse FormData also take
// URLSearchParams.
import { checkbox, integer, multiple, parseForm, text } from "@lunarhue/forms-core/native";

const parseFilters = parseForm({
  q: text(),
  page: integer(1),
  tag: multiple(),
  // True whenever the name is present, even for `?archived=false`.
  archived: checkbox(),
});

// `/products?q=lamp&tag=desk&tag=sale` gives
// `{ q: "lamp", page: 1, tag: ["desk", "sale"], archived: false }`.
export const readFilters = (url: URL) => parseFilters(url.searchParams);
