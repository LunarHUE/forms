# Stability and versioning

Forms will follow [Semantic Versioning](https://semver.org/) from `1.0.0`. Until then a minor release (`0.x.0`) can break your code. Its changelog says what changed and how to migrate. Patch releases are for fixes.

## Package versions

`@lunarhue/forms-core`, `@lunarhue/forms-react` and `@lunarhue/forms-solid` always release together with the same version. If you depend on core directly, keep it at the version of your adapter.

`@lunarhue/forms-schema`, `@lunarhue/forms-bind` and `@lunarhue/forms-devtools` belong to 0.2. They have no 0.3 release and don't accept core 0.3 as a peer.

## What counts as public API

A symbol is public if a package entry point exports it and the [API reference](apps/docs/src/content/docs/reference/api.mdx) or the package's README documents it.

These are not public, and any release can change them:

- Properties that start with a tilde, such as `~form`, except where the reference tells you to use one.
- `@lunarhue/forms-core/adapter`, which is for the framework adapters.
- `@lunarhue/forms-react/legacy` as a direct import. Your bundler resolves to it for React 16.8 and 17.
- Exported types that the reference doesn't describe. They exist so that TypeScript can name inferred types in your declarations.

## Changes that can come in a minor release after 1.0

- New members in result unions, such as a submission's `status` or the `reason` of an unapplied server error. Give a `switch` over one a `default` branch.
- New optional options, and new type parameters that have a default.
- Stricter types where the old ones accepted code that fails at runtime.

Removing or renaming a public export or type is a breaking change.

## Supported versions

| Library | Versions | How |
| --- | --- | --- |
| React | 18 and 19 | Default entry |
| React | 16.8 and 17 | `@lunarhue/react-legacy` resolve condition |
| Solid | 2 | Default entry, with `@solidjs/web` |
| Solid | 1.8 and later 1.x | `@lunarhue/forms-solid/v1` |
| Zod | 4 | `@lunarhue/forms-core/zod` |
| Valibot | 1 | `@lunarhue/forms-core/valibot` |

The browser suite runs on React 16, 17, 18 and 19 and on Solid 1 and 2. [`e2e/contract/frameworks.ts`](e2e/contract/frameworks.ts) lists its known failures. They cover text typed into a Solid root that hydrates after another root was used.
