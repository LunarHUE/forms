# Solid filters

Filters a product list and keeps the filters in the URL, so a reload or a shared link shows the same products.

## Features

- One `parseForm` parser reads both the submitted `FormData` and the page's `URLSearchParams`.
- `multiple`, `integer` and `checkbox` return a string array, a number or `undefined`, and a boolean.
- Custom readers ignore unknown categories and sizes in shared links. Repeated sizes count once.
- The inputs are native and uncontrolled. Their first values come from the URL.

Applying filters replaces the current history entry, so Back leaves the page. The example reads `window.location` while it renders, so render it in the browser only. On a server, parse the request's URL instead.

## Files

- [example.tsx](./example.tsx) has the form and the product list.
- [filters.ts](./filters.ts) parses the filters and writes them to query parameters.
- [products.ts](./products.ts) has sample products and applies the filters to them.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 3,436 B | 1,564 B | 1,345 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
