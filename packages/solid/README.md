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
  createWebSubmit,
  define,
  field,
  pipe,
  validate,
  withFields,
  withValidation,
  type StateHandle,
} from "@lunarhue/forms-solid";
import { For } from "solid-js";

const required = validate((value: string) => (value === "" ? { message: "Required" } : undefined));

const signUp = pipe(define, withFields, withValidation)({
  fields: { name: field("", required), email: field("", required) },
  onSubmit: async (values) => `Signed up ${values.name}.`,
});

function TextField(props: { readonly handle: StateHandle<string>; readonly label: string }) {
  // A handle is read once. Render the component under a keyed `<Show>` to change it.
  const { handle } = props;
  const state = createFieldState(handle);
  const ref = createTextRef(handle);
  return (
    <label>
      {props.label}
      <input ref={ref} value={state().value} onInput={(event) => handle.setValue(event.currentTarget.value)} />
      <For each={state().errors}>{(error) => <span>{error.message}</span>}</For>
    </label>
  );
}

export default function SignUpForm() {
  const form = createForm(signUp);
  const { formProps, submitProps } = createWebSubmit(form);
  return (
    <form {...formProps}>
      <TextField handle={form.field("name")} label="Name" />
      <TextField handle={form.field("email")} label="Email" />
      <button {...submitProps()}>Sign up</button>
      <p>{form.status().status}</p>
    </form>
  );
}
```

Write `form.field("emial")` and the build fails.

`createForm` disposes the form with the component that called it.
`createFieldState`, `createFieldPending` and `createRows` return accessors, and each updates only
when what it reads changes. `createTextRef` keeps text typed into the server's HTML before Solid
hydrated it.

## Solid 1

`@lunarhue/forms-solid/v1` is the same adapter built against Solid 1. It needs
`solid-js` 1.8 or later and no `@solidjs/web`.

```tsx
import { createFieldState, createForm, createWebSubmit, define } from "@lunarhue/forms-solid/v1";
import { render } from "solid-js/web";

const signUp = define({
  defaultValues: { name: "" },
  onSubmit: (values) => `Signed up ${values.name}.`,
});

function SignUp() {
  const form = createForm(signUp);
  const { formProps, submitProps } = createWebSubmit(form);
  const name = form.field("name");
  const state = createFieldState(name);
  return (
    <form {...formProps}>
      <input value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      <button {...submitProps()}>Sign up</button>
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
[the docs](https://forms.lunarhue.dev/solid/introduction) have a page and a demo per feature.

MIT licensed.
