---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `withEngine` for forms with your own submission engine. `withEngine(myEngine)` is a define function like `define`, so `withEngine(myEngine)(config)` and `pipe(withEngine(myEngine), withFields)` both work, and the default engine isn't in the bundle. The engine decides what `submit` does while a submission is pending. `SubmissionEngine`, `SubmissionHooks`, `SubmissionSnapshot` and `Settlement` are its types.
