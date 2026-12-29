# @lunarhue/forms-solid

The Solid adapter for [forms](https://github.com/LunarHUE/forms). The compiler checks field names and
values. You add validation, rows, history and the rest one function at a time, and your bundler
drops the ones you don't import.

The main entry binds Solid 2. On Solid 1.8 or later, import from
`@lunarhue/forms-solid/v1` instead. It has the same functions and types, so a
component moves between the two by changing the import. See [Solid 1](#solid-1).

```sh
npm install @lunarhue/forms-solid
```

## A form

```tsx
import {
  createFieldState,
  createForm,
  createTextRef,
  define,
  field,
  handleSubmit,
  pipe,
  validate,
  withFields,
  withValidation,
  type FieldHandle,
} from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

const required = validate((value: string) => (value === "" ? { message: "Required" } : undefined));

const defineForm = pipe(define, withFields, withValidation);

const signUp = defineForm({
  fields: { name: field("", required), email: field("", required) },
  onSubmit: async (values) => `Signed up ${values.name}.`,
});

function TextField(props: { readonly handle: FieldHandle<string>; readonly label: string }) {
  // A handle is read once. Render the component under a keyed `<Show>` to change it.
  const { handle } = props;
  const state = createFieldState(handle);
  const ref = createTextRef(handle);
  const id = createUniqueId();
  const invalid = () => state().errors.length > 0;
  return (
    <div>
      <label for={id}>{props.label}</label>
      <input
        ref={ref}
        id={id}
        value={state().value}
        aria-invalid={invalid() ? "true" : undefined}
        aria-describedby={invalid() ? `${id}-error` : undefined}
        onInput={(event) => handle.setValue(event.currentTarget.value)}
      />
      <Show when={invalid()}>
        <p id={`${id}-error`}>{state().errors.map(({ message }) => message).join(" ")}</p>
      </Show>
    </div>
  );
}

export default function SignUpForm() {
  const form = createForm(signUp);
  return (
    <form onSubmit={handleSubmit(form)}>
      <TextField handle={form.field("name")} label="Name" />
      <TextField handle={form.field("email")} label="Email" />
      <button type="submit">Sign up</button>
      <p>{form.status().status}</p>
    </form>
  );
}
```

Write `form.field("emial")` and the build fails. It also fails if a field has a check and
the definition has no `withValidation` or `withTimedValidation`.

`FieldHandle<string>` fits a text field of a form, a group or a row. For a whole group, use
`FieldsetHandle<typeof address>`.

Keep the errors outside the `<label>`. A screen reader reads everything in the
label as the field's name, and `aria-describedby` reads the errors after it.

`createForm` disposes the form with the component that called it.
`createFieldState`, `createFieldPending` and `createRows` return accessors, and each updates only
when what it reads changes. `createTextRef` keeps text typed into an `<input>` or `<textarea>` of the
server's HTML before Solid hydrated it.

Moving a row with `createRows` keeps the focused control with it. If focus stays there,
`textProps` and `checkboxProps` leave its touched state and blur validation alone.

### Submit buttons

`handleSubmit(form)` prevents the native submit and calls `form.submit()`. If
`withSubmission` gave the form an intent, pass it second, as in
`handleSubmit(form, { action: "publish" })`. Every button then submits with it.

When buttons need different intents, use `createWebSubmit`:

```tsx
const { handleSubmit, submitProps } = createWebSubmit(form, { fallback: { action: "draft" } });
return (
  <form onSubmit={handleSubmit}>
    <button {...submitProps({ action: "draft" })}>Save draft</button>
    <button {...submitProps({ action: "publish" })}>Publish</button>
  </form>
);
```

This `handleSubmit` is the event handler itself, so don't call it with the form.
`fallback` covers a submit without one of these buttons, such as `requestSubmit()`.

### One line per input

`form.Field` renders its child with one field. `textProps` and `checkboxProps` turn
that field into the props of a native control. None of them needs a `<form>` element.

```tsx
<form.Field name="name">
  {(field) => (
    <>
      <label for={field.id}>Name</label>
      <input {...textProps(field, { describedBy: field.descriptionId })} />
      <p id={field.descriptionId}>As on your passport.</p>
      <Show when={field.errors.length > 0}><p id={field.errorId}>{field.errors[0]?.message}</p></Show>
    </>
  )}
</form.Field>
<form.Field name="agree">{(field) => <input {...checkboxProps(field)} aria-label="Agree" />}</form.Field>
```

`field` has `value`, `errors`, `touched` and `dirty`, and the methods of the handle,
such as `setValue`. The four are getters, so don't destructure them. The
child runs once, and only what reads a changed part updates. For a field in a row or
a nested fieldset, pass its handle: `<form.Field field={members.field(row, "email")}>`.

`textProps` fits an `<input>` or `<textarea>` and keeps text typed before hydration.
Both set `aria-invalid` while there are errors, and a blur marks the field touched and
runs its check if the form has timed ones.

For a field declared with `mask`, `textProps` also formats what the user types and
keeps the caret in place. Text from an input method is formatted when its composition
ends. If you set your own `onInput`, `onBlur` or `onCompositionEnd` after
the spread, call the one from `textProps` in it.

For a select or a number, read `field.value` and call `field.setValue`.

### Field ids

Each `form.Field` makes an `id` with Solid's `createUniqueId`. Two forms, two rows or
two `form.Field`s of one field never share an id, a row keeps its ids when it moves,
and the server's ids match after hydration.

- `field.id` goes on the control. `textProps` and `checkboxProps` set it.
- `field.errorId` goes on the element with the errors. Both functions name it in
  `aria-describedby` while there are errors.
- `field.descriptionId` goes on a help text. They name that one only if you pass it as
  `describedBy`.

Pass `textProps(field, { id: "email" })` for an id of your own. Its errors then belong in
an element with the id `errorId("email")`, not `field.errorId`. Do this for the second
control if one `form.Field` has two, or use `optionId(field.id, option)` for a group of
radios.

If a page hydrates several Solid roots, give each its own `renderId`. Pass the same one
to the server render, such as `renderToString`, and to `hydrate`.

### Your own components

`withUI` puts your components on the form. One in `fields` gets the `field`, and
you give it a `name` or a handle. One in `components` gets the `form`.

```tsx
function TextField(props: { readonly field: TextFieldView; readonly label: string }) {
  return <div><label for={props.field.id}>{props.label}</label><input {...textProps(props.field)} /></div>;
}

const defineForm = pipe(define, withFields, withUI({ fields: { TextField } }));
const signUp = defineForm({ fields: { name: field("") } });
// With `const form = createForm(signUp)`:
<form.TextField name="name" label="Name" />
```

`TextFieldView` fits text inputs. Type the `field` of another component as `FieldView<number>` or
`FieldView<typeof rating>`, and that of a group as `FieldsetView<typeof address>`.

### The form in nested components

Pass the form as a prop, or wrap the components in `<FormProvider form={form}>` and call
`useFormContext(signUp)` in them. It returns the closest provider's form with the types of
`signUp`, and throws if that form was made from another definition. Without an
argument it returns the closest form as `AnyMountedForm`. You can read its fields, but not write them
or call `submit`.

## Solid 1

`@lunarhue/forms-solid/v1` is the same adapter built against Solid 1. It needs
`solid-js` 1.8 or later and no `@solidjs/web`.

```tsx
import { createFieldState, createForm, define, field, handleSubmit, pipe, withFields } from "@lunarhue/forms-solid/v1";
import { render } from "solid-js/web";

const defineForm = pipe(define, withFields);

const signUp = defineForm({
  fields: { name: field("") },
  onSubmit: (values) => `Signed up ${values.name}.`,
});

function SignUp() {
  const form = createForm(signUp);
  const name = form.field("name");
  const state = createFieldState(name);
  return (
    <form onSubmit={handleSubmit(form)}>
      <label for="name">Name</label>
      <input id="name" value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      <button type="submit">Sign up</button>
      <p>{form.status().status}</p>
    </form>
  );
}

render(() => <SignUp />, document.getElementById("app")!);
```

Solid 1 applies each write as it happens, where Solid 2 holds writes until
the next flush. So on Solid 1 an effect over a field can run once per write
instead of once per tick.

## More

The [main README](https://github.com/LunarHUE/forms#readme) covers the whole library, and
[the docs](https://forms.lunarhue.dev/solid/introduction) have a page per feature. Coming from 0.2? Follow the
[migration guide](https://forms.lunarhue.dev/solid/migration).

MIT licensed.
