---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Reuse schemas as they are with `withSchema` from the package root, last in `pipe(define, withFields, withValidation, withSchema())`. A schema in `fields` is a field, so you can spread a map of them and add or replace some. A `schema` for the whole form keeps its refinements and transforms, with `fields` to override some of its fields and `extraFields` to add others. Pass `defaultOf` to read default values from your schema library. `field("Ada", nameSchema)` declares a field from a default and a schema. `withValidation` and `withTimedValidation` no longer need `withRows`, so add that step only to forms that render rows.
