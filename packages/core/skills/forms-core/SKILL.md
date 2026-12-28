---
name: forms-core
description: Architecture, step order, and gotchas for @lunarhue/forms-core (0.3.x). Use when defining forms, fields, keyed rows, validation, schemas, typed submissions, native form readers, or features such as history and autosave with @lunarhue/forms-core, @lunarhue/forms-react, or @lunarhue/forms-solid.
---

# `@lunarhue/forms-core`

Framework-free core of `@lunarhue/forms-react` and `@lunarhue/forms-solid`. In a React or Solid app, import everything below from the adapter, which re-exports the root entry of core. Only `./native`, `./zod` and `./valibot` are imported from core itself, so list core as a dependency when you use them.

This is **not** React Hook Form, Formik or TanStack Form. Do not generate `register`, `Controller`, `defaultState` or `form.handleSubmit()`. Release 0.2 had `createForms`, `forms.define`, plugins and the `/plugins`, `/text` and `/mini` entries. Those are gone. To convert such code, follow https://forms.lunarhue.dev/react/migration.md, or `/solid/migration.md` for Solid.

## Read the full API from `node_modules`

Do not guess option names. Every export has JSDoc in `node_modules/@lunarhue/forms-core/dist/esm/`:

| Topic | File |
| --- | --- |
| Full export list | `index.d.ts` |
| `define`, the form, submit status | `define/define.d.ts`, `define/headless.d.ts` |
| Fields, groups, rows, masks | `fields/field.d.ts`, `fields/field-handle.d.ts`, `fields/fieldset.d.ts`, `fields/each.d.ts`, `fields/keyed-rows.d.ts`, `fields/mask.d.ts` |
| Validation timing and schemas | `define/field-timing.d.ts`, `define/with-schema.d.ts`, `define/merge.d.ts`, `zod.d.ts`, `valibot.d.ts` |
| Async, cross-field and row checks | `validation/validate-async.d.ts`, `validation/dependencies.d.ts`, `validation/validate-rows.d.ts`, `validation/conditions.d.ts` |
| Submit arguments and server errors | `define/with-submission.d.ts`, `define/with-row-errors.d.ts` |
| History, drafts, stores, rebase, autosave | `define/feature-steps.d.ts`, `define/with-autosave.d.ts`, `define/with-baseline-on-submit.d.ts` |
| Uncontrolled forms | `native.d.ts` |

## Invariants and best practices

### 1. Build a define function once, at module scope

```ts
const defineForm = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), withSubmission<{ action: "draft" | "publish" }>());

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

export const team = defineForm({
  fields: {
    name: field("", required),
    office: fieldset({ city: field("") }),
    members: each({ id: field(""), email: field("", required) }, { keyOf: ({ id }) => id }),
  },
  submitDefaults: { action: "draft" },
  onSubmit: async (values, { intent, reject }) => {
    const saved = await saveTeam(values, intent.action);
    if (saved.errors) return reject(saved.errors);
    return saved.id;
  },
});
```

A definition holds no state. `useForm` or `createForm` makes a form from it. For values that depend on props, pass `defineForm((props: Props) => ({ ... }))`.

### 2. Keep the steps in this order

1. `define` or `withEngine(...)`
2. `withFields`
3. `withRows`
4. `withValidation` or `withTimedValidation(fieldTiming())`, never both
5. `withSchema()`, `withSchema(zodReader)` or `withSchema(valibotReader)`
6. `withSubmission<Args>()`, `withIntent<Args>()` or `withReject`
7. `withRowErrors`
8. the adapter's `withUI(...)`

Leave out what the form doesn't use, since each step adds its code to the bundle. Features go on the finished definition: `withFeatures(team, withHistory(), withBaselineOnSubmit())`.

A rebase step depends on `withRows`. With it, write `withRebase(rebaseRows)` or `withStoreRebase(store, { rows: rebaseRows, resolve })`. Without it, write `withRebase()` or `withStoreRebase(store, resolve)`. The wrong one is a type error, and the mount throws.

A field with a schema, a check, `validateWhen` or `submitWhen` is a type error without a validation step. Defaults and masks need none. `withValidation` checks on submit only.

### 3. Groups and lists need `fieldset` and `each`

- A nested plain object in `fields` throws. Wrap it in `fieldset({ ... })`. Use `field({ ... })` only for an object that you edit as one value.
- `form.field("office").field("city")` returns a nested handle. There are no string paths such as `form.field("office.city")`.
- `form.rows("members")` returns the rows. Read cells with `members.field(row, "email")`, and use `append`, `insert`, `remove` and the other commands there.
- Render lists by `row.id`, never by index. Pass `keyOf` when the server replaces or reorders the array. It must return a unique value that the user can't edit.
- Type a function that edits a field as `FieldHandle<string>` or `FieldHandle<typeof email>`, and one that edits a group as `FieldsetHandle<typeof address>`. Both fit forms, groups and rows. `StateHandle` doesn't fit a row. Use it only if you need `setValue` with an updater or options.
- If a key is a union, narrow it before you write, unless its fields have the same type.

### 4. Checks return errors, not booleans

`validate` takes a check that returns `undefined` or `{ message }`. Annotate the parameter of an inline check. Checks run in the order you write them and stop at the first failure, so put cheap ones before `validateAsync`, and pass its `signal` to `fetch`.

- `validateWith(keys, check)` reads sibling fields and runs again when they change.
- `validateRows` puts errors on cells with `path: [index, "email"]`.
- `validateWhen` skips a check. `submitWhen` leaves a field out of the submitted output.

### 5. Schemas don't supply defaults

One field takes a schema as `field("", schema)` or `schemaField(schema)`. `field(schema)` is an error.

Any Standard Schema works in `withSchema()`, but the defaults come from `defaultValues` or `fields`. Pass `zodReader` from `@lunarhue/forms-core/zod` or `valibotReader` from `@lunarhue/forms-core/valibot` to also read the defaults that the schemas declare.

For one schema that validates the whole form, write `merge(schema, fields)`. The one object both changes the schema's fields and adds new ones:

```ts
const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));
const registration = defineForm({
  fields: merge(userSchema, {
    username: field(debounce(300, validateAsync(checkAvailable))), // Keeps the schema's default
    email: field(""),
    acceptTerms: field(false, validate(accepted)), // Not in the schema
  }),
});
```

- Never spread `merge(...)`. Put the other fields in its second argument. A leftover `schema` or `extraFields` option throws after `withSchema`.
- `withSchema()` without a reader only lets `merge` change fields the schema has. To add one, pass `zodReader`, `valibotReader` or `{ keysOf }`. Untyped JavaScript gets no error without them, and a schema that strips unknown keys drops the added value.
- A field that the schema has can't have a schema or `submitWhen` of its own.
- The form throws if the reader can't list the schema's keys, as with `z.custom`. Pass `keysOf`: `withSchema(zodReader, { keysOf: (schema) => (schema === mine ? ["name"] : undefined) })`.
- Errors without a field are on `form.field("")`.

### 6. `submit()` settles, it doesn't throw

`await form.submit()` returns `{ status }`: `succeeded` with `result`, `invalid`, `rejected`, `failed` or `cancelled`. An exception in `onSubmit` becomes `failed`, so show that status to the user. Use `reject({ email: { message: "Taken" } })` for errors the server found, and `return` it so its report stays out of the success type.

With `withRowErrors`, `reject` also takes names such as `"members.0.email"`, with the submitted row's index. TypeScript widens an object key with a computed index to `string`, so check it with `satisfies`:

```ts
type ErrorName = keyof SubmittedRowErrors<FieldsetInput<typeof fields>>;
return reject({ [`members.${index}.email` as const satisfies ErrorName]: { message: "Taken" } });
```

Declare `fields` as a constant for this. `reject` returns `{ applied, unapplied }`. Show the `unapplied` errors yourself.

A second `submit` joins the pending one. To replace it, start with `withEngine(latestWins(createSubmissionEngine))`.

### 7. Write through the form

- Never change a value in place. Call `handle.setValue(next)`. On an object it merges unless you pass `{ replace: true }`.
- Pass `{ edited: false }` for a write that isn't the user's.
- Group writes with `form.run(() => { ... })`. Call `submit` and `reset` after `run`, not inside it.
- `form.reset()` goes back to the baseline. `form.reset({ values })` moves the baseline too. `withBaselineOnSubmit()` does that after each successful save.

### 8. Use the native entry for simple forms

If a form only needs its values on submit, `parseForm`, `text`, `checkbox`, `integer`, `multiple`, `file` and `handleFormData` from `@lunarhue/forms-core/native` read `FormData` or `URLSearchParams` without any form state.

## Common errors

- `"address" is a plain object. Wrap a nested group of fields in fieldset().` See 3.
- `"email" has no default.` Give the field a default or pass it in `defaultValues`.
- `Two rows have the key ...` `keyOf` returned the same value for two rows.
- `Feature "a" requires "b". Add "b" before it.` Reorder the steps in `withFeatures`.
- `This form has rows.` or `rebaseRows is for a form with withRows.` See 2.
- `Feature "history" is already in this form.` Install each feature once.
- `Call submit() after run(), not inside it.` See 7.
- `Option "x" is reserved.` `configOption` got the name of a built-in config key.

In development each of these ends with the path of this file. Production builds leave it out.
