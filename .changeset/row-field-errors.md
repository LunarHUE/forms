---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `errors` to the fields of keyed rows in forms made with `withRows`, at any depth. `rows.field(row, key).setErrors({ message: "Taken" })` puts errors on one field of a row, and `useFieldState` and `createFieldState` return them. They are kept with the array's own errors, each with a `path` that has the row's current index. They follow the row when it moves, and go away when that field changes, the row is removed or the form is reset.
