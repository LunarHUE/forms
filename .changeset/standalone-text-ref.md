---
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `useTextRef` for React and `createTextRef` for Solid. Each takes the handle of a string field of a form from the standalone `define` and returns a ref for its `<input>`. Text typed into the server's HTML before the input hydrated is written to the field, and the focus and selection stay. If the field changed first, its value wins.
