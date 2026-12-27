# @lunarhue/forms-core

The framework-free core of [forms](https://github.com/LunarHUE/forms): values, rows, validation, submit
and features such as undo and saved drafts. It has no dependencies.

You rarely install this yourself. The React and Solid adapters depend on it
and re-export all of it:

```sh
npm install @lunarhue/forms-react   # or @lunarhue/forms-solid
```

Install core directly when you write an adapter or share definitions between
packages.

```sh
npm install @lunarhue/forms-core
```

## Define a form

Everything comes from `@lunarhue/forms-core`. `pipe` adds only the steps a form
needs, so a bundler drops the rest.

```ts
import { define, each, field, fieldset, pipe, validate, withFields, withRows, withValidation } from "@lunarhue/forms-core";

const defineForm = pipe(define, withFields, withRows, withValidation);
const required = validate((value: string) => (value ? undefined : { message: "Required" }));

export const team = defineForm({
  fields: {
    title: field("", required),
    office: fieldset({ city: field(""), postcode: field("") }),
    members: each({ id: field(""), name: field("", required) }, { keyOf: ({ id }) => id }),
  },
  onSubmit: async (values) => save(values),
});
```

Mount the definition with your adapter's `useForm` or `createForm`.

Use `fieldset` for a nested object and `each` for a list of rows. The top-level
`fields` and the row passed to `each` stay plain objects. Read a nested handle
with `form.field("office").field("city")`. Use `field({ ... })` for an object
that you edit as a single value.

| Export | What it does |
| --- | --- |
| `define`, `withEngine`, `configOption`, `pipe` | Make the define function: with the default submission engine, with your own, or with options of your own |
| `withFields`, `field`, `fieldset`, `withRows`, `each` | Declare fields, nested objects and lists with keyed rows |
| `withValidation`, `withTimedValidation`, `withSchema` | Check on submit, check while the user types, and use a Standard Schema for the whole form |
| `validate`, `validateWith`, `validateAsync`, `validateRows`, `validateWhen`, `submitWhen`, `schemaField`, `debounce` | Put checks and conditions on a field |
| `withFeature`, `withFeatures`, `withHistory`, `withPersist`, `withRebase`, `withStore`, `withStoreRebase` | Add custom per-form APIs, undo, saved drafts, fresh server data and a store you own |
| `withSubmission`, `withReject` | Add typed submit arguments and server errors, or server errors alone |
| `withRowErrors` | After either submission step, reject nested names such as `members.0.email` using submitted indexes. Use `keyOf` to follow reordered rows. |
| `withAutosave`, `withBaselineOnSubmit` | Save edits after a delay and mark the submitted values clean on success |
| `handleSubmit(form, args)` | Makes the `onSubmit` of a `<form>` element. It prevents the native submit and submits the form with `args` |
| `webSubmit` | Does the same for a form whose submit buttons each have their own arguments |

## More

See the [React](https://github.com/LunarHUE/forms/tree/main/packages/react) and [Solid](https://github.com/LunarHUE/forms/tree/main/packages/solid) packages for mounting examples.

MIT licensed.
