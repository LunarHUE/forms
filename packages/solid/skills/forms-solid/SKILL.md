---
name: forms-solid
description: Architecture, reactivity rules, and gotchas for @lunarhue/forms-solid (0.3.x) on Solid 2, and ./v1 on Solid 1.8 or later. Use when building, refactoring, or reviewing Solid forms with @lunarhue/forms-solid.
---

# `@lunarhue/forms-solid`

Solid adapter over `@lunarhue/forms-core`. It re-exports the root entry of core, so import `define`, the steps, the primitives and the prop helpers from one place.

- **Solid 2** (`solid-js` and `@solidjs/web` 2.x): `@lunarhue/forms-solid`.
- **Solid 1.8 or later**: `@lunarhue/forms-solid/v1`, with the same functions and types. Never mix the two entries in one app.

This is **not** TanStack Form or Modular Forms. Do not generate `createForm(() => ({ ... }))`, `form.createField` or React hooks such as `useForm`. On Solid 2, also check `node_modules/solid-js/skills/solid-2.0/SKILL.md` for its reactivity rules.

## Read the full API from `node_modules`

Do not guess signatures. Read the types and their JSDoc:

| Topic | File |
| --- | --- |
| Primitives, `FormProvider`, `textProps`, `withUI` | `node_modules/@lunarhue/forms-solid/dist/esm/index.d.ts` |
| Definitions, step order, validation, rows, features | `node_modules/@lunarhue/forms-core/skills/forms-core/SKILL.md` |

Strict package managers such as pnpm may nest core below the adapter. Read `forms-core` before you write a definition.

## Invariants and best practices

### 1. Define at module scope, mount with `createForm`

```tsx
import { checkboxProps, createForm, define, field, handleSubmit, pipe, textProps, validate, withFields, withValidation } from "@lunarhue/forms-solid";
import { Show } from "solid-js";

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const defineForm = pipe(define, withFields, withValidation);

const signUp = defineForm({
  fields: { email: field("", required), news: field(false) },
  onSubmit: async (values) => `Welcome, ${values.email}`,
});

export function SignUp() {
  const form = createForm(signUp);
  return (
    <form onSubmit={handleSubmit(form)} novalidate>
      <form.Field name="email">
        {(email) => (
          <>
            <label for={email.id}>Email</label>
            <input type="email" {...textProps(email)} />
            <Show when={email.errors.length > 0}><p id={email.errorId}>{email.errors[0]?.message}</p></Show>
          </>
        )}
      </form.Field>
      <form.Field name="news">{(news) => <label><input {...checkboxProps(news)} /> Send me news</label>}</form.Field>
      <button type="submit" disabled={form.status().status === "submitting"}>Sign up</button>
      <Show when={form.status().status === "failed"}><p role="alert">Something went wrong. Try again.</p></Show>
    </form>
  );
}
```

Call `createForm` in a component body. Its owner disposes the form, which then refuses submits. Props for the definition are read once.

### 2. Never destructure a field

The child of `form.Field` runs once. `value`, `errors`, `touched` and `dirty` are getters, so read them in JSX or a memo:

```tsx
// Bad: reads each once and never updates
<form.Field name="email">{({ value, errors }) => <p>{value}</p>}</form.Field>

// Good
<form.Field name="email">{(email) => <p>{email.value}</p>}</form.Field>
```

### 3. Call the accessors

`form.status` is an accessor, so write `form.status().status`. In core and React it is an object with `get`. These return accessors too, and need an owner such as a component body:

- `createFieldState(handle)`, then `state().value`.
- `createFieldPending(handle)` for async checks.
- `createSelection(form, (state) => ...)` for a derived value. `<Subscribe>` is the same as a component, and its child gets an accessor.
- `createRows(rows)` for a list.

`form.get()` in JSX isn't tracked.

### 4. Render rows with `<For>`

```tsx
const members = form.rows("members");
const rows = createRows(members);
return (
  <For each={rows()}>
    {(row) => (
      <form.Field field={members.field(row, "email")}>
        {(email) => <input {...textProps(email)} aria-label="Email" />}
      </form.Field>
    )}
  </For>
);
```

A row object stays the same through edits and moves, so `<For>` keeps its elements and focus. Don't use `<Index>` or key by index. Pass a handle as `field` for a cell or a nested field. `name` takes only top-level names.

### 5. Bind controls with the prop helpers

- `textProps(field)` fits an `<input>` or `<textarea>`. `checkboxProps(field)` fits a checkbox. For a select or a number, use `field.value` and `field.setValue`.
- Spread the helper first. If you then set your own `onInput`, `onBlur` or `onCompositionEnd`, call the helper's handler in it, or the field stops updating, checking or formatting.
- Point the label at `field.id` and render errors in an element with `field.errorId`, outside the label.
- For a custom `id`, pass `textProps(field, { id })` and give the error element `errorId(id)`.

### 6. Submit

`onSubmit={handleSubmit(form)}` calls `form.submit()`. When buttons submit different arguments, use `const { handleSubmit, submitProps } = createWebSubmit(form)`. That `handleSubmit` is the event handler itself, so write `onSubmit={handleSubmit}`.

### 7. Share fields and components

- `withUI(createFormUI({ fields: { TextField }, components: { SaveBar } }))` goes last in the `pipe` and gives `<form.TextField name="email" />`. Such a component reads `props.field.value`, without destructuring `props`.
- `useFormContext(signUp)` reads the closest `<FormProvider form={form}>` and types it by the definition. Passing the form as a prop typed `FormOf<typeof signUp>` works too. Without a definition you get `AnyMountedForm`, whose fields you can read but not write, and whose `submit` you can't call.
- Type a component by what it gets. `TextFieldView` and `CheckboxFieldView` fit the prop helpers. For other views use `FieldView<number>`, `FieldView<typeof rating>` or `FieldsetView<typeof address>`, as in `function Stars(props: { field: FieldView<number> })`. For handles use `FieldHandle<string>` and `FieldsetHandle<typeof address>`, which also fit rows.
- `withUI` checks each component against the finished form, so a type error there names a component whose `form` or `field` doesn't fit.

### 8. Server rendering

The server renders the form's initial values, and hydration starts from them. `textProps` keeps text typed before hydration. If a page hydrates several roots, give each its own `renderId`, the same one in the server render and in `hydrate`. Persisted drafts appear after mount.

## Common errors

- `useFormContext needs a FormProvider around the component.` Add the provider, or pass the form as a prop.
- `The form of the closest FormProvider was made from another definition ...` Pass the definition that the closest form came from.
- `A form already has "reset", so withUI can't add it.` Rename the component.

In development these end with the path of this file. Production builds leave it out. Other errors come from core.
