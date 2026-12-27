---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Validate forms from the standalone `define` with steps from the package root. `pipe(define, withFields, withRows, withValidation)` checks the fields on every submit, and `onSubmit` gets what their schemas return. `withTimedValidation(fieldTiming())` in its place also checks on edits and blurs, and gives the form `validate` and its field handles `handleBlur` and `pending`. Put checks on a field with `validate`, `validateWith`, `validateAsync`, `debounceAsync`, `validateRows` and `schemaField`, and make them conditional with `submitWhen` and `validateWhen`. Errors in rows follow their row when it moves.
