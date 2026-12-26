---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `define`, which defines a form without `createForms`. It takes a config, or a callback that makes one from each instance's props. `withFields(define)` also takes `fields` declared with `field`, and `configOption<Option>("name")(define)` adds a typed option of your own. `InputOf`, `OutputOf`, `PropsOf` and `ResultOf` read a definition's types. `useForm` and `createForm` don't take these definitions yet.
