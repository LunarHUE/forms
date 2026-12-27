---
"@lunarhue/forms-core": minor
---

Fields in a fieldset or a row have `handleBlur` in a form with `withTimedValidation`. It touches and checks the field that was blurred. The fields beside it show no errors, and their checks don't run, until they are blurred too or the whole field is checked by its own blur, `validate` or a submit.
