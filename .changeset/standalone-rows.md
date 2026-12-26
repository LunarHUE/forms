---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `each` and `withRows` for lists of rows in forms from the standalone `define`. `withRows(withFields(define))` gives the form `rows(name)`, which edits, adds, removes and moves rows by identity. `rows.field(row, key)` is the handle of one field of a row. `useFieldState`, `createFieldState`, `useTextRef` and `createTextRef` take it. `useRows` for React and `createRows` for Solid give the rows in order. A moved row keeps its elements, focus and selection.
