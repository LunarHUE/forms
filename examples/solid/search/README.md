# Solid search

Searches help articles when the form is submitted. The browser keeps the input's value, so typing doesn't update any Solid state.

## Features

- `handleFormData` prevents the page load and passes the submitted `FormData` to a callback.
- The data includes the button that was pressed, so "Search titles only" sends `scope=titles`.
- `parseForm` and `text` turn the entries into `{ q: string; scope: string }`.

## Files

- [example.tsx](./example.tsx) has the form and the results.
- [articles.ts](./articles.ts) has sample articles and the search function. Replace it with your own search.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 1,994 B | 1,060 B | 904 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
