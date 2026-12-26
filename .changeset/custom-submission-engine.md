---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `defineForm` and `withEngine` for forms with your own submission engine. `pipe(defineForm, withEngine(myEngine), withFields)` works like `pipe(define, withFields)`, and the default engine isn't in the bundle. The engine decides what `submit` does while a submission is pending. `SubmissionEngine`, `SubmissionHooks`, `SubmissionSnapshot` and `Settlement` are its types.
