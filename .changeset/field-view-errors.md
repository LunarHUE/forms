---
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

`TextFieldView` and `CheckboxFieldView` now default to `FormError` so components can read `error.message` directly. For custom errors, use `TextFieldView<MyError>` or `CheckboxFieldView<MyError>`. Components that ignore errors can use `unknown` as the type argument.
