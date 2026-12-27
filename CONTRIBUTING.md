# Contributing

Thanks for looking. This is a small project with a few firm habits, and they
are all written down here. What CI enforces is marked as such.

## Setup

You need [Bun](https://bun.sh) at the version in `package.json`'s
`packageManager` field and Node at the version in `.node-version`. With Nix,
`nix develop` gives you both (`nix develop .#e2e` adds the system libraries
Playwright's browsers need so `bunx playwright install` works on NixOS). You can
also open the repo in a Dev Container (VS Code, DevPod or GitHub Codespaces),
which installs Bun, Node, dependencies and Chromium automatically.

```sh
bun install
bunx playwright install chromium   # once, for the browser suite
```

Packages read each other from source, so you never build before you test.

## The checks

Run these checks from the repo root before you
push.

```sh
bun run typecheck
bun run lint
bun run test
bun run build
bun run check:package
bun run check:consumer-types
bun test ./packages/core/test/boundaries.test.mjs
node packages/core/test/consumer.mjs
```

`typecheck` also writes declarations for the fixtures in `scripts/fixtures`,
which export forms, definitions and fieldsets with inferred types the way an
app does. If an adapter stops exporting a type those inferred types name, it
fails with TS2883 ("cannot be named").

The browser suite is separate. It runs the same specs against every adapter,
once for each major of its framework that the adapter supports.

```sh
bun run e2e:changed   # the majors your change can reach
bun run e2e           # every major
```

CI runs `e2e:changed` on a pull request and the full suite on `main`, one job
per browser. Chromium runs every major, and only `e2e (chromium)` must pass
to merge. Firefox and WebKit run the newest major of each framework (React
19, Solid 2). A red Firefox or WebKit job still deserves a look before you
ask for review. Once a week every major runs in all three.
A pull request into `next/0.3.0` runs only Chromium, and the pull request from
`next/0.3.0` into `main` runs every major in all three.
[e2e/README.md](e2e/README.md) explains how the suite is laid out and how it
picks.

## How work lands

1. **Open an issue first.** Say what is wrong or missing and what done looks
   like. For a bug, a failing test or a small reproduction is the best
   description there is. Typos and one-line fixes can skip this.
2. **One pull request per issue**, against `main`, with `Closes #<issue>` in
   the description.
3. **Small commits**, one logical change each, with a short imperative subject:
   "Keep the caret when a mask reformats", not "fixes" or "Updated mask.ts".
4. **Add a changeset** if your change reaches a published package. See below.

A pull request merges when the checks and the Chromium browser suite pass and a
maintainer has read it.

## Changesets

Every pull request that changes the source of a published package needs a
changeset. CI fails without one.

```sh
bun run changeset
```

Pick the packages you changed and write one or two sentences for the people
who use the library. Say what changed for them, not what you did to the code.

- **patch**: a fix, or anything that changes no one's code.
- **minor**: a breaking change or a new feature. Until 1.0 a minor may break.

The published packages share one version, so the bump you pick applies to all
of them at release.

A change no user can see, such as a refactor, a test or a comment, needs no
changeset. Ask a maintainer to add the `no-changeset` label and the check
passes.

## Releases

Maintainers do these, by hand for now.

1. Each merge to `main` updates a "Version Packages" pull request. It collects
   the pending changesets, bumps the versions and writes the changelogs. Merge
   it when you want a release. It runs the six checks and skips the browser
   suite, which already ran on the same source on `main`.
2. Wait for CI on `main`, which runs the browser suite in every browser. Then,
   on an up-to-date `main`, log in to npm and publish:

   ```sh
   npm login
   bun run release
   git push --follow-tags
   ```

`bun run release` builds, packs each package with Bun and publishes the
tarballs in dependency order. It skips versions already on npm, so it is safe
to run again after a failure. Never run `npm publish` inside a package
folder. That ships `workspace:` versions nobody can install.

Docs deployments are paused during the rewrite. Once the docs app is back in
the workspace and builds against 0.3, set the repository variable
`FORMS_DOCS_READY` to `true` to enable previews and release deployments.

## Size

During the 0.3 cutover, pull requests targeting `next/0.3.0` and the draft
integration PR skip package previews and size reports. The docs app is
outside the workspace until its examples use the standalone API.

CI enforces size limits and tree shaking. After building, run `bun run size`
and `bun scripts/check-feature-retention.mjs` to check
which features reach a consumer bundle. The headless and native fixtures
are available through `bun scripts/size-headless.mjs` and
`node scripts/size-native.mjs`.

## Code style

oxlint enforces most of it. The rest:

- TypeScript in strict mode. No `any`, and no cast where a type guard works.
- Write code that reads at a glance. `while (true)`, not `for (;;)`.
- Component props are a named interface, destructured in the signature. In
  Solid, don't destructure props, since that drops reactivity.
- No higher-order components. Share adapter code as plain functions and plain
  components.
- Comments say why, not what.
- A message the user can hit goes through `problem()` and gets an entry in
  [apps/docs/src/content/errors.mdx](apps/docs/src/content/errors.mdx).

## Tests

- Unit tests sit next to the file they test as `*.test.ts`. Type tests are
  `*.test-d.ts`.
- A bug fix comes with a regression test that fails without the fix. If a
  user can hit the bug while using a form in a browser, it also needs an e2e
  spec, as well as the unit test.
- Behaviour a user can see in a browser belongs in the `e2e` suite, written
  once and run against every adapter. If a spec passes on one adapter and
  fails on another, that is a bug, not a difference to document.

## Adapters

An adapter is done when it passes the `e2e` suite. Add an app under
`e2e/apps/<framework>` and one package per supported major beside it, add
each major to `e2e/contract/frameworks.ts`, and make every spec pass.
[e2e/README.md](e2e/README.md) has the steps. Open an issue before you start one, since it is a
lot of work to throw away.

## Security

Don't open a public issue for a vulnerability. [SECURITY.md](SECURITY.md)
says how to report one.
