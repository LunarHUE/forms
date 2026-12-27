---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `handleSubmit(form, args)`, which makes the `onSubmit` of a `<form>`. It prevents the native submit and submits the form with `args`, typed by what the form's `submit` takes.

For buttons with different arguments, add `useWebSubmit` for React and `createWebSubmit` for Solid, also in `./v1`. Each takes a form and returns `handleSubmit`, the `onSubmit` of its `<form>`, and `submitProps`, which gives a submit button typed arguments for the form's `submit`, as in `<button {...submitProps("publish")}>`. Enter uses the default button's arguments. A submit without such a button uses `fallback`, which is required when `submit` needs an argument. `webSubmit` from the core package root does the same without a framework.

Use `withIntent<Args>()` to pass typed submit arguments and defaults to `onSubmit` without shipping server error placement. Use `withSubmission<Args>()` when the handler also needs `reject`.
