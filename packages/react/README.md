# @lunarhue/forms-react

The React adapter for [forms](https://github.com/LunarHUE/forms). TypeScript checks field names, and your
bundler drops the features you don't import. Works with React 18 and later, and
with React 16.8 and 17 through a resolve condition.

```sh
npm install @lunarhue/forms-react
```

## React 16.8 and 17

The default build uses React 18's `useSyncExternalStore`. On
React 16.8 or 17, have your bundler resolve with the `@lunarhue/react-legacy`
condition, which picks a build with a fallback. Without it, a
development build throws `react:legacy` when the adapter loads.

```ts
// Vite
import { defaultClientConditions, defaultServerConditions, defineConfig } from "vite";

export default defineConfig({
  resolve: { conditions: ["@lunarhue/react-legacy", ...defaultClientConditions] },
  ssr: {
    resolve: {
      conditions: ["@lunarhue/react-legacy", ...defaultServerConditions],
      externalConditions: ["@lunarhue/react-legacy"],
    },
  },
});
```

```js
// webpack or Rspack
resolve: { conditionNames: ["@lunarhue/react-legacy", "..."] }

// esbuild. Custom conditions drop the default `module`, so list it again.
conditions: ["@lunarhue/react-legacy", "module"]

// Next with webpack, in next.config.js
webpack(config) {
  config.resolve.conditionNames = ["@lunarhue/react-legacy", ...(config.resolve.conditionNames ?? ["..."])];
  return config;
}

// Next with Turbopack, which has no conditions setting, in next.config.js
turbopack: { resolveAlias: { "#lunarhue/react": "@lunarhue/forms-react/legacy" } }
```

When Node loads the adapter itself, as an unbundled server does, run it with
`NODE_OPTIONS=--conditions=@lunarhue/react-legacy`.

## A form

```tsx
import {
  define,
  field,
  type FieldHandle,
  handleSubmit,
  pipe,
  useFieldState,
  useForm,
  useSubmitStatus,
  useTextRef,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-react";
import { useId } from "react";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const defineForm = pipe(define, withFields, withValidation);

const signUp = defineForm({
  fields: {
    name: field("", required),
    email: field("", required),
  },
  onSubmit: (values) => `Signed up ${values.name}.`,
});

interface TextFieldProps {
  readonly handle: FieldHandle<string>;
  readonly label: string;
}

// Your own input. It renders again only when its own field changes.
function TextField({ handle, label }: TextFieldProps) {
  const id = useId();
  const { value, errors } = useFieldState(handle);
  const invalid = errors.length > 0;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input
        ref={useTextRef(handle)}
        id={id}
        value={value}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onChange={(event) => handle.setValue(event.target.value)}
      />
      {invalid && <p id={`${id}-error`}>{errors.map(({ message }) => message).join(" ")}</p>}
    </div>
  );
}

export default function SignUpForm() {
  const form = useForm(signUp);
  const submission = useSubmitStatus(form);
  return (
    <form onSubmit={handleSubmit(form)}>
      <TextField handle={form.field("name")} label="Name" />
      <TextField handle={form.field("email")} label="Email" />
      <button type="submit">Sign up</button>
      <p role="status">{submission.status === "succeeded" ? submission.result : ""}</p>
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
`useId` needs React 18. On 16.8 and 17, pass each field an `id`.

Call `define` outside the component. If every render makes its own definition,
`useForm` keeps the first form and logs `form:unstable` in development.

## Hooks

| Hook | What it does |
| --- | --- |
| `useForm(definition, props)` | Makes the form and keeps it for the life of the component |
| `useFieldState(handle)` | Reads one field's value, flags and errors |
| `useFormContext(definition)` | Returns the form of the closest `FormProvider` |
| `useFieldPending(handle)` | Tells whether an asynchronous check of the field is waiting or running |
| `useRows(rows)` | Reads the rows of an `each` field |
| `useSubmitStatus(form)` | Reads the current or last submission, such as `submitting` or `succeeded` |
| `useTextRef(handle)` | Keeps text typed before React hydrated the `<input>` or `<textarea>` |
| `useWebSubmit(form)` | Gives each submit button of a `<form>` its own arguments |

These hooks render on a server and hydrate. To read the whole form, call
`useSyncExternalStore(form.subscribe, form.get, form.get)`. Without its third
argument React throws on the server.

### Submit buttons

`handleSubmit(form)` prevents the native submit and calls `form.submit()`. If
`withSubmission` gave the form an intent, pass it second, as in
`handleSubmit(form, { action: "publish" })`. Every button then submits with it.

When buttons need different intents, use `useWebSubmit`:

```tsx
const { handleSubmit, submitProps } = useWebSubmit(form, { fallback: { action: "draft" } });
return (
  <form onSubmit={handleSubmit}>
    <button {...submitProps({ action: "draft" })}>Save draft</button>
    <button {...submitProps({ action: "publish" })}>Publish</button>
  </form>
);
```

This `handleSubmit` is the event handler itself, so don't call it with the form.
`fallback` covers a submit without one of these buttons, such as `requestSubmit()`.

### Bind a field

`form.Field` renders one field and passes it to its child. Only that field's
changes render it again. `textProps` and `checkboxProps` turn the field into the
props of a native control. None of this needs a `<form>` element.

```tsx
<form.Field name="name">
  {(name) => (
    <>
      <label htmlFor={name.id}>Name</label>
      <input {...textProps(name, { describedBy: name.descriptionId })} />
      <p id={name.descriptionId}>As on your passport.</p>
      {name.errors.length > 0 && <p id={name.errorId}>{name.errors[0]?.message}</p>}
    </>
  )}
</form.Field>
<form.Field name="agree">{(agree) => <input {...checkboxProps(agree)} aria-label="Agree" />}</form.Field>
```

`name` is a top-level field. For a field in a nested fieldset or a row, pass its
handle, as in `field={rows.field(row, "email")}`. The child gets `value`,
`errors`, `touched` and `dirty`, the handle's members such as `setValue`, and the
handle itself as `handle`.

`textProps` fits an `<input>` or `<textarea>`, and its ref keeps text typed before
hydration. Both functions set `aria-invalid`, and a blur marks the field touched
and runs its check if the form has timed ones. For a select, a number or a component that reports values, such as
`onValueChange`, use `value` and `setValue`.

For a field declared with `mask`, `textProps` also formats what the user types and
keeps the caret in place. Text from an input method is formatted when its composition
ends. If you set your own `onChange`, `onBlur` or `onCompositionEnd` after
the spread, call the one from `textProps` in it.

### Field ids

Each `form.Field` makes an `id` with React's `useId`. Two forms, two rows or two
`form.Field`s of one field never share an id, a keyed row keeps its ids when it
moves, and the server's ids match after hydration.

- `field.id` goes on the control. `textProps` and `checkboxProps` set it.
- `field.errorId` goes on the element with the errors. Both functions name it in
  `aria-describedby` while there are errors.
- `field.descriptionId` goes on a help text. They name that one only if you pass
  it as `describedBy`.

Pass `textProps(field, { id: "email" })` for an id of your own. Its errors then
belong in an element with the id `errorId("email")`, not `field.errorId`. Do this
for the second control if one `form.Field` has two, or use
`optionId(field.id, option)` for a group of radios.

If a page has several React roots, give each its own `identifierPrefix`. Pass the
same one to the server render and to `hydrateRoot`.

React 16.8 and 17 have no `useId`. There the three ids are empty strings on the
server and in the first render, and each `form.Field` renders once more when it
mounts to get them. So the server's HTML has no link between a label and its
control. If it needs one, pass an `id` of your own and use it in the label too.

### Your own components

`withUI` puts your components on the form. One in `fields` gets a field's view as
`field`, and its caller passes `name` or a handle. One in `components` gets `form`.

```tsx
function TextField({ field, label }: { field: TextFieldView; label: string }) {
  return <><label htmlFor={field.id}>{label}</label><input {...textProps(field)} /></>;
}

const ui = createFormUI({ fields: { TextField } });
const defineForm = pipe(define, withFields, withUI(ui));
const contact = defineForm({ fields: { email: field("") } });

// In a component, with `const form = useForm(contact)`:
<form.TextField name="email" label="Email" />
```

`TextFieldView` fits text inputs. Type the `field` of another component as `FieldView<number>` or
`FieldView<typeof rating>`, and that of a group as `FieldsetView<typeof address>`.

A component can't have the name of a member of the form, such as `reset`. That
throws `ui:name`.

### Share a form

Wrap a part of the page in `<FormProvider form={form}>` to read the form below it
without passing it down. `useFormContext(contact)` has the types of `contact` and
throws if the closest form came from another definition. `useFormContext()` returns
the closest form as `AnyMountedForm`. You can read its fields, but not write them or call `submit`.

## Steps and features

This entry also exports everything in `@lunarhue/forms-core`, so you install
and import one package. Add a step to a definition for what it needs:

- `withRows` and `each` for lists with keyed rows.
- `withValidation` checks on submit. `withTimedValidation` also checks on edits and blurs.
- `withSchema` and `schemaField` take any [Standard Schema](https://standardschema.dev), such as one from Zod or Valibot.
- `withFeatures` adds `withHistory`, `withPersist`, `withRebase`, `withStore` and `withStoreRebase`. If the form has rows, use `withRebase(rebaseRows)` or `withStoreRebase(store, { rows: rebaseRows })`.

## More

The [main README](https://github.com/LunarHUE/forms#readme) has a longer example, and
[the docs](https://forms.lunarhue.dev/react/introduction) have a page per feature. Coming from 0.2? Follow the
[migration guide](https://forms.lunarhue.dev/react/migration).

MIT licensed.
