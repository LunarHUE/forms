# @lunarhue/forms

Typed forms for React and Solid. You build a form from small steps, such as fields, rows, validation and autosave, and your bundler drops the steps you don't import.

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
      <form.Field name="name">
        {(name) => (
          <>
            <label htmlFor={name.id}>Name</label>
            <input {...textProps(name)} />
            {name.errors.length > 0 && <p id={name.errorId}>{name.errors[0]?.message}</p>}
          </>
        )}
      </form.Field>
      <button type="submit">Sign up</button>
    </form>
  );
}
```

## Install

```sh
npm install @lunarhue/forms-react    # React 16.8 or later
npm install @lunarhue/forms-solid    # Solid 2, or Solid 1.8 and later from /v1
```

React 16.8 and 17 need the `@lunarhue/react-legacy` resolve condition. The [install guide](apps/docs/src/content/docs/install.mdx) has the setup for each bundler.

## Packages

These three packages share one version.

| Package | What it has |
| --- | --- |
| [`@lunarhue/forms-core`](packages/core) | Definitions, fields, rows, validation, submission and features, without a framework |
| [`@lunarhue/forms-react`](packages/react) | Everything in core, plus `useForm`, hooks and props for native controls |
| [`@lunarhue/forms-solid`](packages/solid) | Everything in core, plus `createForm`, accessors and props for native controls. Solid 1 uses `/v1`. |

Import from your adapter. Add `@lunarhue/forms-core` as a direct dependency only for these entry points:

| Entry | What it has |
| --- | --- |
| `@lunarhue/forms-core/native` | Readers for `FormData` and `URLSearchParams`, for forms that need no state |
| `@lunarhue/forms-core/zod` | `zodReader`, which reads the defaults of Zod 4 schemas |
| `@lunarhue/forms-core/valibot` | `valibotReader`, which reads the defaults of Valibot 1 schemas |

`@lunarhue/forms-schema`, `@lunarhue/forms-bind` and `@lunarhue/forms-devtools` were part of 0.2 and have no 0.3 release. They don't work with core 0.3.

## Documentation

The source of the 0.3 guides is in [`apps/docs`](apps/docs/src/content/docs). Until 0.3 is released, [forms.lunarhue.dev](https://forms.lunarhue.dev) describes 0.2.

- [Introduction](apps/docs/src/content/docs/introduction.mdx) and [your first form](apps/docs/src/content/docs/basics/first-form.mdx)
- [Migrate from 0.2](apps/docs/src/content/docs/migration.mdx)
- [Best practices](apps/docs/src/content/docs/best-practices)
- [API reference](apps/docs/src/content/docs/reference/api.mdx)
- [Examples](examples)
- [Using Forms with AI assistants](apps/docs/src/content/docs/integrations/ai.mdx). Each package also ships a guide for its own version under `skills/`.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, pull requests, changesets and releases. [STABILITY.md](STABILITY.md) says what can change between versions, and [ROADMAP.md](ROADMAP.md) lists what is open before `1.0.0`. Report security issues through [SECURITY.md](SECURITY.md).

### Repo scripts

Run these from the repository root with `bun run <script>`.

| Script | What it does |
| --- | --- |
| `typecheck` | Runs `tsc` on the packages, scripts, examples, comparisons and e2e suites. Packages resolve from source, so you don't need to build first. |
| `lint` | Runs `oxlint` with type-aware rules, and the React Compiler rules on `packages/react`. |
| `test` | Runs the Vitest runtime tests and the `*.test-d.ts` type tests. |
| `build` | Builds ESM, CommonJS and `.d.ts` files for each package. |
| `check:package` | Checks the packed packages with `publint` and `arethetypeswrong`. Needs `build`. |
| `check:consumer-types` | Checks the declarations that `tsc` writes for an app's own forms. |
| `size` | Checks the bundle size limits. Needs `build`. |
| `e2e` | Runs the [Playwright suite](e2e/README.md) on every supported React and Solid major. |
| `e2e:changed` | Runs only the majors your changes since `origin/main` can reach. `--base <ref>` changes the base. |
