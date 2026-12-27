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
  pipe,
  type StateHandle,
  useFieldState,
  useForm,
  useTextRef,
  useWebSubmit,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-react";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const signUp = pipe(define, withFields, withValidation)({
  fields: {
    name: field("", required),
    email: field("", required),
  },
  onSubmit: (values) => `Signed up ${values.name}.`,
});

interface TextFieldProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

// Your own input. It renders again only when its own field changes.
function TextField({ handle, label }: TextFieldProps) {
  const { value, errors } = useFieldState(handle);
  return (
    <label>
      {label}
      <input
        ref={useTextRef(handle)}
        value={value}
        aria-invalid={errors.length > 0}
        onChange={(event) => handle.setValue(event.target.value)}
      />
      {errors.map(({ message }) => (
        <span key={message}>{message}</span>
      ))}
    </label>
  );
}

export default function SignUpForm() {
  const form = useForm(signUp);
  const { formProps, submitProps } = useWebSubmit(form);
  return (
    <form {...formProps}>
      <TextField handle={form.field("name")} label="Name" />
      <TextField handle={form.field("email")} label="Email" />
      <button {...submitProps()}>Sign up</button>
    </form>
  );
}
```

Write `form.field("emial")` and the build fails.

## Hooks

| Hook | What it does |
| --- | --- |
| `useForm(definition, props)` | Makes the form and keeps it for the life of the component |
| `useFieldState(handle)` | Reads one field's value, flags and errors |
| `useFieldPending(handle)` | Tells whether an asynchronous check of the field is waiting or running |
| `useRows(rows)` | Reads the rows of an `each` field |
| `useTextRef(handle)` | Keeps text typed before React hydrated the input |
| `useWebSubmit(form)` | Connects the form to a `<form>` element and its submit buttons |

## Steps and features

This entry also exports everything in `@lunarhue/forms-core`, so you install
and import one package. Add a step to a definition for what it needs:

- `withRows` and `each` for lists with keyed rows.
- `withValidation` checks on submit. `withTimedValidation` also checks on edits and blurs.
- `withSchema` and `schemaField` take any [Standard Schema](https://standardschema.dev), such as one from Zod or Valibot.
- `withFeatures` adds `withHistory`, `withPersist`, `withRebase`, `withStore` and `withStoreRebase`.

## More

The [main README](https://github.com/LunarHUE/forms#readme) has a longer example, and
[the docs](https://forms.lunarhue.dev/react/introduction) have a page and a demo per feature.

MIT licensed.
