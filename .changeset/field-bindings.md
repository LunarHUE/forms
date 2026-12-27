---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Connect a field to an external store with `bindField(handle, store)`. Call the returned function to unsubscribe. The store supplies the initial value unless you pass `{ initial: "form" }`.

Use `textProps(field)` or `checkboxProps(field)` inside `form.Field` to bind native controls without a form submit handler. Use `field.id` for the label and `field.errorId` for the error message. To associate help text, pass `{ describedBy: field.descriptionId }` and give the help text that ID. If you override the control ID, use `errorId(id)` for its errors.

Compose reusable UI with `createFormUI`, `extendFormUI` and `withUI`. A definition’s own `ui` overrides shared components. Use `FormProvider` and `useFormContext` when descendants need the mounted form.

Use `select` outside components or `Subscribe` in JSX to follow part of a form, field or submission status. React also exposes `useSelector` and Solid exposes `createSelection`.

Use `<form onSubmit={handleSubmit(form)}>` for a native form. For per-button arguments, use the web submit helpers’ `handleSubmit` and `submitProps` instead of spreading `formProps`.
