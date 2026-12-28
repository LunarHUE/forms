---
name: forms-react
description: Architecture, best practices, and gotchas for @lunarhue/forms-react (0.3.x), including ./legacy for React 16.8 and 17. Use when building, refactoring, or reviewing React forms with @lunarhue/forms-react.
---

# `@lunarhue/forms-react`

React adapter over `@lunarhue/forms-core`. It re-exports the root entry of core, so import `define`, the steps, the hooks and the prop helpers from `@lunarhue/forms-react`.

This is **not** React Hook Form, Formik or TanStack Form. Do not generate `register`, `Controller`, `useController` or `form.handleSubmit()`.

## Read the full API from `node_modules`

Do not guess hook signatures. Read the types and their JSDoc:

| Topic | File |
| --- | --- |
| Hooks, `FormProvider`, `textProps`, `withUI` | `node_modules/@lunarhue/forms-react/dist/esm/index.d.ts` |
| Definitions, step order, validation, rows, features | `node_modules/@lunarhue/forms-core/skills/forms-core/SKILL.md` |

Strict package managers such as pnpm may nest core below the adapter. Read `forms-core` before you write a definition.

## Invariants and best practices

### 1. Define at module scope, mount with `useForm`

```tsx
import { checkboxProps, define, field, handleSubmit, pipe, textProps, useForm, useSubmitStatus, validate, withFields, withValidation } from "@lunarhue/forms-react";

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const defineForm = pipe(define, withFields, withValidation);

const signUp = defineForm({
  fields: { email: field("", required), news: field(false) },
  onSubmit: async (values) => `Welcome, ${values.email}`,
});

export function SignUp() {
  const form = useForm(signUp);
  const submission = useSubmitStatus(form);
  return (
    <form onSubmit={handleSubmit(form)} noValidate>
      <form.Field name="email">
        {(email) => (
          <>
            <label htmlFor={email.id}>Email</label>
            <input type="email" {...textProps(email)} />
            {email.errors.length > 0 && <p id={email.errorId}>{email.errors[0]?.message}</p>}
          </>
        )}
      </form.Field>
      <form.Field name="news">{(news) => <label><input {...checkboxProps(news)} /> Send me news</label>}</form.Field>
      <button type="submit" disabled={submission.status === "submitting"}>Sign up</button>
      {submission.status === "failed" && <p role="alert">Something went wrong. Try again.</p>}
    </form>
  );
}
```

A definition made during render triggers `form:unstable`. `useForm` reads its props on the first render only. To load another record, give the component a `key`, or call `form.reset({ values })`.

### 2. Subscribe where you render

`useForm` returns one stable object and doesn't re-render on edits. Calling `form.get()` during render reads the values once and never updates.

- One field: `form.Field`, or `useFieldState(handle)` in your own component.
- A derived value: `useSelector(form, (state) => ...)`, or `<Subscribe source={form} select={...}>` to keep the update out of the parent. Pass `equals` if the selector returns a new object each time.
- Submission: `useSubmitStatus(form)`. Async checks: `useFieldPending(handle)`.

### 3. Render rows by `row.id`

```tsx
const members = form.rows("members");
return useRows(members).map((row) => (
  <form.Field key={row.id} field={members.field(row, "email")}>
    {(email) => <input {...textProps(email)} aria-label="Email" />}
  </form.Field>
));
```

`useRows` re-renders when rows are added, removed or moved, not when a cell changes. Pass a handle as `field` for a cell or a nested field. `name` takes only top-level names.

### 4. Bind controls with the prop helpers

- `textProps(field)` fits an `<input>` or `<textarea>`. `checkboxProps(field)` fits a checkbox. For a select, a number or a component with `onValueChange`, use `field.value` and `field.setValue`.
- Spread the helper first. If you then set your own `onChange`, `onBlur` or `onCompositionEnd`, call the helper's handler in it, or the field stops updating, checking or formatting.
- Point the label at `field.id` and render errors in an element with `field.errorId`, outside the label.
- For a custom `id`, pass `textProps(field, { id })` and give the error element `errorId(id)`.

### 5. Submit

`onSubmit={handleSubmit(form)}` calls `form.submit()`. When buttons submit different arguments, use `const { handleSubmit, submitProps } = useWebSubmit(form)`. That `handleSubmit` is the event handler itself, so write `onSubmit={handleSubmit}`.

### 6. Share fields and components

- `withUI(createFormUI({ fields: { TextField }, components: { SaveBar } }))` goes last in the `pipe` and gives `<form.TextField name="email" />`. Declare the components outside a render.
- `useFormContext(signUp)` reads the closest `<FormProvider form={form}>` and types it by the definition. Passing the form as a prop typed `FormOf<typeof signUp>` works too. Without a definition you get `AnyMountedForm`, whose fields you can read but not write, and whose `submit` you can't call.
- Type a component by what it gets. `TextFieldView` and `CheckboxFieldView` fit the prop helpers. For other views use `FieldView<number>`, `FieldView<typeof rating>` or `FieldsetView<typeof address>`, as in `function Stars({ field }: { field: FieldView<number> })`. For handles use `FieldHandle<string>` and `FieldsetHandle<typeof address>`, which also fit rows.
- `withUI` checks each component against the finished form, so a type error there names a component whose `form` or `field` doesn't fit.

### 7. Server rendering

The hooks render on a server and hydrate with the form's initial values. `textProps` keeps text typed before hydration. If a page has several roots, give each its own `identifierPrefix`, the same one in the server render and in `hydrateRoot`. In React Server Components, import this package only from `"use client"` modules. Persisted drafts appear after mount.

### 8. React 16.8 and 17

Resolve with the `@lunarhue/react-legacy` condition, or alias `#lunarhue/react` to `@lunarhue/forms-react/legacy`. Field ids are empty until mount there, so pass your own `id` if server HTML needs labels linked.

## Error codes (`@lunarhue/forms-react: <code>`)

- `form:definition`: `useForm` got something that `define` didn't make.
- `form:unstable`: Every render made a new definition. Move `define` to module scope.
- `context:missing`: `useFormContext` found no `FormProvider` above it.
- `context:definition`: The closest form came from another definition than the one passed.
- `ui:name`: A `withUI` component has the name of a form member, such as `reset`.
- `react:legacy`: React is older than 18 and the `@lunarhue/react-legacy` condition isn't set.

Development messages have a sentence and the path of this file. Production has only the code. Errors without a code come from core.
