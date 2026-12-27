---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Connect a field to an external store with `bindField(handle, store)`. Call the returned function to unsubscribe. The store supplies the initial value unless you pass `{ initial: "form" }`.

Use `textProps(field)` or `checkboxProps(field)` inside `form.Field` to bind native controls without a form submit handler. Pass an `id` and render the field’s errors at `errorId(id)` to associate them with the control.

Compose reusable UI with `createFormUI`, `extendFormUI` and `withUI`. A definition’s own `ui` overrides shared components. Use `FormProvider` and `useFormContext` when descendants need the mounted form.

Use `select` outside components or `Subscribe` in JSX to follow part of a form, field or submission status. React also exposes `useSelector` and Solid exposes `createSelection`.

Use `<form onSubmit={handleSubmit(form)}>` for a native form. For per-button arguments, use the web submit helpers’ `handleSubmit` and `submitProps` instead of spreading `formProps`.
