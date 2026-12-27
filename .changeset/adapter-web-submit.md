---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `useWebSubmit` for React and `createWebSubmit` for Solid, also in `./v1`. Each takes a form and returns `formProps` for its `<form>` and `submitProps`, which gives a submit button typed arguments for the form's `submit`, as in `<button {...submitProps("publish")}>`. Enter uses the default button's arguments. A submit without such a button uses `fallback`, which is required when `submit` needs an argument. `webSubmit` from the core package root does the same without a framework.
