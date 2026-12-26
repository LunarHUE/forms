---
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
"@lunarhue/forms-core": minor
---

Add `useFieldState` for React and `createFieldState` for Solid. Each takes a field handle of a form from the standalone `define` and gives the field's value, `dirty`, `touched` and errors. Only a change to that field updates it. In Solid it returns an accessor.
