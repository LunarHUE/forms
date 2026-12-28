---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

**Breaking:** 0.3 replaces `createForms`, field types and the plugin host with definitions that you build from small steps. Every 0.2 form needs changes.

Import `define`, `pipe` and the steps a form needs from your adapter, make the definition outside the component, and mount it with `useForm` in React or `createForm` in Solid.

```tsx
import { define, field, handleSubmit, pipe, textProps, useForm, validate, withFields, withValidation } from "@lunarhue/forms-react";

const defineForm = pipe(define, withFields, withValidation);

const required = validate((value: string) => (value ? undefined : { message: "Required" }));

const signUp = defineForm({
  fields: { name: field("", required) },
  onSubmit: (values) => console.log(values.name),
});

export function SignUp() {
  const form = useForm(signUp);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="name">{(name) => <input {...textProps(name)} aria-label="Name" />}</form.Field>
      <button type="submit">Sign up</button>
    </form>
  );
}
```

The [migration guide](https://github.com/LunarHUE/forms/blob/main/apps/docs/src/content/docs/migration.mdx) goes through each step. In short:

| 0.2 | 0.3 |
| --- | --- |
| `createForms` | `pipe(define, withFields, ...)` |
| `defineField` and field components on a form | `createFormUI` and `withUI` |
| `forms.fieldset` | `fieldset({ ... })` in `fields` |
| `arrays()` and `Items` | `each` and `withRows`, read with `useRows` or `createRows` |
| `useField`, `createField` | `useFieldState`, `createFieldState`, or `form.Field` |
| `useFormState`, `form.State` | `useSubmitStatus` in React, `form.status()` in Solid, or `Subscribe` |
| `inputProps`, `textareaProps` | `textProps` |
| Validation on blur by default | `withTimedValidation(fieldTiming())`. `withValidation` checks only on submit. |
| `debounced(check, ms)` | `debounce(ms, validateAsync(check))` |
| `history()`, `persist()`, `rebase()`, `baselineOnSubmit()` | `withHistory`, `withPersist`, `withRebase`, `withBaselineOnSubmit`, added with `withFeatures` |
| `dirty()` | Built in. Fields have `dirty` without a plugin. |
| `rules()` and `ruled` | `validateWhen` and `submitWhen`. Hide the field in your component. |
| `bind()` | `withStore`, `withStoreRebase`, or `bindField` for one field |
| `definePlugin` | `withFeature` for an API on the form, `configOption` for an option in the config |
| `masked`, `cleaned`, `displayed` | `field("", mask(format))` |

`pipe` was a validator helper in 0.2 and now composes definition steps.

`zodReader` and `valibotReader` read only the defaults a schema declares. The 0.2 plugins also started strings at `""`, booleans at `false` and arrays at `[]`. TypeScript now asks for those.

TypeScript doesn't report these changes:

- A masked field stores the formatted text the user sees. In 0.2 it could store the bare digits.
- A submit that the server's errors refuse ends as `rejected`, not `invalid`.
- A refused submit no longer moves focus to the first invalid field.
- `onSubmit` gets the objects the form holds, so don't change them in place.
- `textProps` doesn't set `name` on the input.

These have no built-in replacement: `focusOnInvalid`, `useInvalidFields` and `createInvalidFields`, `errorsByKind`, `mapError`, the `disabled` flag on fields, and the props helpers for selects, radios, checkbox groups, numbers and ranges. Use `field.value` and `field.setValue` for those controls.

The `/mini`, `/plugins` and `/text` entry points are gone. React 16.8 and 17 still use the `@lunarhue/react-legacy` condition, and Solid 1.8 and 1.9 still import from `@lunarhue/forms-solid/v1`.

`@lunarhue/forms-schema`, `@lunarhue/forms-bind` and `@lunarhue/forms-devtools` have no 0.3 release. They need core 0.2, so remove them when you upgrade. `withSchema` and `withStore` replace the first two. Devtools has no replacement.
