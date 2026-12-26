---
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `useFieldPending` for React and `createFieldPending` for Solid. Each takes a field handle of a form that checks fields on edits and blurs, and tells whether an asynchronous check of that field is delayed or running. Only a change to that updates it. In Solid it returns an accessor.
