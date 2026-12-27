---
"@lunarhue/forms-core": minor
---

Use `return reject(errors)` to leave a submit handler early without adding its error report to the success type. Nested server error names now check the field names and row indexes at each level.

In a form's `onSubmit`, `reject()` and late calls to `reject` now return an empty placement report instead of `undefined`. A late call still writes nothing. Check `signal.aborted` for cancellation.
