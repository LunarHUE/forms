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

The `checks` job in CI runs these in this order. Run them from the repo root
before you push.

```sh
bun run typecheck
bun run lint
bun run test
bun run build
bun run examples:size --check
bun run size
bun scripts/check-feature-retention.mjs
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

CI has one browser job for Chromium, one for Firefox and one for WebKit.

| Run | What it tests |
| --- | --- |
| Pull request into `main` | `e2e:changed`. Firefox and WebKit run only the newest major of each framework (React 19, Solid 2). |
| Pull request into `next/0.3.0` | `e2e:changed` in Chromium only |
| Pull request from `next/0.3.0` into `main` | Every major in all three browsers |
| Push to `main` | Every major in Chromium, and the newest in Firefox and WebKit |
| Once a week, or a manual run | Every major in all three browsers |

A merge into `main` needs three green checks: `checks`, `e2e (chromium)` and
`changeset`. A red Firefox or WebKit job still deserves a look before you ask
for review. If a pull request changes only `.md` files, changesets, issue
templates or licenses, `checks` and the browser jobs pass without running
anything. The docs site's `.mdx` pages don't count as docs here.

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

A pull request merges when the required checks pass and a maintainer has read
it.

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
   it when you want a release. It runs `checks` and skips the browser suite,
   which already ran on the same source on `main`.
2. Wait for CI on `main`. Then, on an up-to-date `main`, log in to npm and
   publish:

   ```sh
   npm login
   bun run release
   git push --follow-tags
   ```

`bun run release` deletes `.release`, builds, packs each package with Bun and
publishes the tarballs in dependency order. It skips versions already on npm,
so it is safe to run again after a failure. Never run `npm publish` inside a package
folder. That ships `workspace:` versions nobody can install.

Push the three package tags together. The stable core tag triggers the
[GitHub Release workflow](.github/workflows/github-release.yml). It checks that
the core, React and Solid tags point to the same commit, then creates one
`vX.Y.Z` release with generated notes and links to the package changelogs.
Prereleases are excluded. If a package tag was missing, push it and rerun
the failed workflow. Rerunning leaves an existing release intact.

## Docs site

The site is in [`apps/docs`](apps/docs), and its [README](apps/docs/README.md)
says how to edit and check it. `bun run test` includes its unit tests. No
workflow runs its `typecheck` or `test:e2e` scripts, so run those yourself.

| Site | What deploys it |
| --- | --- |
| Pull request preview | A push to a branch of this repo that touches the docs, comparisons, packages or `bun.lock`. Forks get none. |
| [next.forms.lunarhue.dev](https://next.forms.lunarhue.dev) | A push to `main` that touches the same files |
| [forms.lunarhue.dev](https://forms.lunarhue.dev) | A pushed `@lunarhue/forms-core@*` release tag, or a manual run of "Docs production" |

All three deploy only while the repository variable `FORMS_DOCS_READY` is
`true` and the Cloudflare secrets are set. Otherwise the workflow skips the
deploy and still passes, so check the variable before you push a release tag. If
you set it afterwards, run "Docs production" by hand. It deploys the latest
release tag unless you give it a `ref`.

## Size

Every pull request except "Version Packages" gets installable preview packages.
Every one that changes code also gets a size report, as a comment or, from a
fork, only in the job summary.

CI enforces size limits and tree shaking. After building, run `bun run size`
and `bun scripts/check-feature-retention.mjs` to check
which features reach a consumer bundle.

## Code style

oxlint enforces most of it. The rest:

- TypeScript in strict mode. No `any`, and no cast where a type guard works.
- Write code that reads at a glance. `while (true)`, not `for (;;)`.
- Component props are a named interface, destructured in the signature. In
  Solid, don't destructure props, since that drops reactivity.
- No higher-order components. Share adapter code as plain functions and plain
  components.
- Comments say why, not what.
- An error the user can hit goes through a helper that adds the path of the
  packaged guide in development. Core and Solid throw `misuse(message)`. React
  uses `problem(code)` and `warn(code)`.
- When you add or change such an error, update
  [apps/docs/src/content/errors.mdx](apps/docs/src/content/errors.mdx) and the
  package's guide under `skills/`. Each React code needs one
  `<a id="react:<code>"></a>` anchor there, and a test checks that. Don't rename
  a code, since installed versions link to it.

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
