---
"@lunarhue/forms-core": patch
"@lunarhue/forms-react": patch
"@lunarhue/forms-solid": patch
---

Keep each `withRows` form on its own `fields` when a custom submission engine resolves or mounts the same definition while the form is being made. Before, the form took the fields of the later one, so with a `keyOf` that depends on props its rows were matched by the wrong key when the array was replaced or reset.
