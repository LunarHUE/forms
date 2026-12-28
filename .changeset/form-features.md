---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

New in 0.3 definitions:

- **Validation.** `validate`, `validateWith`, `validateAsync`, `debounce` and `validateRows` put checks on a field, and `validateWhen` and `submitWhen` make them conditional. `withTimedValidation` also checks nested fields and rows on their own blur. A new row shows no errors until the user blurs one of its fields or submits. With `on: "input"`, an edit shows them too.
- **Schemas.** Any Standard Schema works on a field, as in `field("", schema)` or `schemaField(schema)`. After `withSchema()`, `fields` also takes schemas directly, and `merge(schema, { ... })` validates the whole form with one schema, refinements and transforms included. The second argument changes the schema's fields or adds new ones. `onSubmit` gets the schema's output.
- **Rows.** `form.rows(name)` adds, removes and moves rows by identity, at any depth. Values, errors, `dirty`, `touched`, focus and selection follow a row when it moves. `keyOf` matches rows to server data by your own id.
- **Submission.** `submit()` resolves to a result that includes the attempt's `intent`. `withIntent` types submit arguments, `withReject` adds `reject(errors)` for server errors, and `withSubmission` does both. `withRowErrors` puts server errors on nested fields and rows. `handleSubmit(form)` handles a `<form>`, and `useWebSubmit` or `createWebSubmit` gives each button its own arguments. `withEngine` replaces the submission engine, and `latestWins` cancels the pending submission when a new one starts.
- **Features.** `withAutosave` saves after a pause in editing. `withStoreRebase` follows an external store without losing unsaved edits. Rebasing merges edits to separate cells and rows. A form with `withRows` passes `rebaseRows`, as in `withRebase(rebaseRows)`.
- **Components.** `FormProvider` and `useFormContext` share a mounted form. `select` and `Subscribe` follow part of a form. `FieldView`, `FieldHandle`, `FormView` and `FormOf` type your own components, and `withUI` checks yours against the finished form.

Steps you don't import stay out of your bundle. Each package also ships a guide for coding assistants under `skills/`, and development errors point to it.
