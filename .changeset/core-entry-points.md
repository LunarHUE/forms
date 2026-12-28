---
"@lunarhue/forms-core": minor
---

Add three entry points. Install `@lunarhue/forms-core` as a direct dependency to import them.

- `@lunarhue/forms-core/native` reads `FormData` and `URLSearchParams` with `parseForm`, without mounting a form. `handleFormData` does the same for a native form's submit event.
- `@lunarhue/forms-core/zod` has `zodReader` for Zod 4. `withSchema(zodReader)` starts a form from the defaults its schemas declare. This replaces `@lunarhue/forms-schema/zod`.
- `@lunarhue/forms-core/valibot` has `valibotReader`, which does the same for Valibot 1. This replaces `@lunarhue/forms-schema/valibot`.

`@lunarhue/forms-core/adapter` is for the framework adapters and can change in any release.
