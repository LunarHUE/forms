---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Read declared input defaults with `withZod()` from `@lunarhue/forms-core/zod` or `withValibot()` from `@lunarhue/forms-core/valibot`. Add the adapter after `withFields` and validation. Supply `defaultOf` for application-specific defaults.

Access nested fields with `form.field("address").field("city")`. Use `rows.append()` to create a row from defaults, passing any required values. Use `defaultFactory` for values that must be fresh for each row.
