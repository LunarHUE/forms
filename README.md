# @lunarhue/forms

This branch contains the 0.3 rewrite of Forms. Start with the [0.3 introduction](apps/docs/src/content/docs/introduction.mdx), browse the [examples](examples), or read the [best practices](apps/docs/src/content/docs/best-practices). The [published guides](https://forms.lunarhue.dev) still describe 0.2.

For coding assistants, see [using Forms with AI](apps/docs/src/content/docs/integrations/ai.mdx). Each package ships its own guide under `skills/`.

## Packages

- `@lunarhue/forms-core` defines forms and provides optional steps for fields, rows, validation and store integration.
- `@lunarhue/forms-react` re-exports core and mounts definitions with `useForm`. React 16.8 and 17 use the `@lunarhue/react-legacy` condition.
- `@lunarhue/forms-solid` re-exports core and mounts definitions with `createForm`. Use `@lunarhue/forms-solid/v1` for Solid 1.8 and 1.9.

Import `define`, `pipe` and the steps you use from the same entry point.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, pull request workflow, changesets, and bundle-size checks. See [ROADMAP.md](ROADMAP.md) for the path to `1.0.0` and [STABILITY.md](STABILITY.md) for versioning and API stability guarantees. Report security issues through [SECURITY.md](SECURITY.md).

### Repo scripts

Run from the repository root with `bun run <script>`:

- `typecheck`: runs `tsc` across the active packages, scripts and e2e suites (packages resolve from source, no build needed first).
- `lint`: runs `oxlint` with type-aware rules and React Compiler rules for `packages/react`.
- `test`: runs Vitest runtime tests and `*.test-d.ts` type tests.
- `build`: builds ESM (`dist/esm`), CJS (`dist/cjs`), and `.d.ts` bundles in dependency order.
- `check:package`: runs `publint` and `arethetypeswrong` on packed packages (requires `build`).
- `size` checks standalone entry-point budgets (requires `build`).
- `e2e`: runs the Playwright suite in [`e2e`](e2e/README.md) across supported React and Solid majors.
- `e2e:changed`: runs only the e2e majors affected by changes since `origin/main` (`--base <ref>` overrides the base).
