---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Compose definition steps with `pipe`. `pipe(define, withAudit, withFields, withRows)` is `withRows(withFields(withAudit(define)))`, where `withAudit` is a step from `configOption`. A step in the wrong place is a type error. A `pipe` that starts with a validator or a schema still chains checks as before.
