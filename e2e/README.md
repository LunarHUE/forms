# End-to-end suite

One Playwright suite that every adapter must pass, on every major of its
framework the adapter supports. Each framework has a small app that renders
the same forms, server-renders them and hydrates them. Each supported major
builds that app against its own copy of the framework. The same spec files
run against every major, one Playwright project each: `react16`, `react17`,
`react18`, `react19`, `solid1` and `solid2`. A spec that passes on React 19 and fails
on Solid 2 or React 17 is a bug in an adapter or in core.

The suite is private (`@lunarhue/forms-e2e`) and isn't part of the six root
checks.

## Running it

From the repo root:

```sh
bun run e2e                                # every major
bun run e2e:changed                        # majors the changes since origin/main reach
bun run e2e:changed --base <ref>           # ... since another ref
bun run e2e:changed --framework react17    # only the majors named, repeatable
bun run e2e:changed --newest               # only react19 and solid2, combinable with the rest
bun run e2e:changed --dry-run              # print the choice and why, run nothing
bun run e2e -- -- --grep rows              # anything after the second -- goes to Playwright
```

Playwright needs Chromium once: `bunx playwright install chromium` in `e2e`.

Every major runs in Chromium. Set `E2E_BROWSER` to `firefox` or `webkit` to
run in that browser instead, after installing it the same way:

```sh
E2E_BROWSER=firefox bun run e2e --newest
```

Each run builds the apps it needs once, in production mode, and starts one
server per major on the port in `contract/frameworks.ts`. Playwright stops
them when the run ends. Specs run in parallel.

A run fails when it has no major to run. `--framework` fails on an unknown
name, and when `--newest` drops every major it named. `E2E_FRAMEWORKS`,
which `run.ts` sets for the Playwright config, fails the same way when it is
empty. Only `e2e:changed` without `--framework` can run nothing and pass, when
the changed files reach no major. It prints why.

Firefox runs with form history off (`browser.formfill.enable`). Specs in a
worker share one Firefox profile, so a value one spec submits would otherwise
be suggested in a later one, and the suggestion popup can swallow a click's
`mousedown`.

A Firefox spec that fails unexpectedly attaches `firefox-input-events` to its
report. It lists the last 200 pointer, mouse, click and focus events the
current document saw, with each one's target and the active element. It holds
no field values or page text. In CI it is in the `playwright-report-firefox`
artifact.

## The matrix in CI

CI runs one job per browser: `e2e (chromium)`, `e2e (firefox)` and
`e2e (webkit)`. Only the Chromium job must pass to merge.

| Run | Chromium | Firefox and WebKit |
| --- | --- | --- |
| Pull request | every major the changes reach | `react19` and `solid2`, if the changes reach them |
| Pull request into `next/0.3.0` | every major the changes reach | not run |
| Pull request from `next/0.3.0` into `main` | every major | every major |
| Push to `main` | every major | `react19` and `solid2` |
| Weekly, and manual runs | every major | every major |

Older majors break on framework changes, which Chromium catches. Browser
differences rarely depend on the framework's major, so Firefox and WebKit run
the newest major of each framework, marked `newest` in
`contract/frameworks.ts`, and the weekly run does the full grid. The weekly
run also catches a new browser build that breaks something when no code
changed.

`bun x playwright test` in `e2e` works too, and runs every major.

## How `e2e:changed` picks

It lists the files changed against the base (committed, uncommitted and
untracked), then:

- Docs (Markdown anywhere, changesets, `LICENSE`, issue templates)
  count for nothing. Docs alone run nothing. CI uses the same rule to skip
  its checks on a docs-only change, except on the pull request from
  `next/0.3.0` into `main`, which runs everything.
- A file outside every workspace package, such as root config, `bun.lock` or
  a file of a package that was deleted, runs every framework.
- A file inside a package runs every major whose app depends on that
  package, directly or through others. The graph comes from the workspace
  `package.json` files. Each major's package depends on its framework's
  shared app, so a change to the React adapter or to `apps/react-shared`
  runs every React major, and a change to `apps/react17` runs only
  `react17`. Every app depends on this package, so a change to the specs, the
  contract or the server runs everything. So does a change to core, which
  both adapters depend on.

It prints one line per major saying why it runs or why it was skipped.
`--newest` then drops every major that isn't the newest, and says which.
The decision is `changed/pick.ts`, a pure function with its own unit tests,
which run in the root `test`.

## Layout

- `contract/`: everything apps and specs share, with no framework in it. The
  scenario list, each scenario's starting values, labels and expected server
  HTML (`contract/scenarios/*.ts`), the state probe and the list of framework
  majors with the specs each one is known to fail. It imports nothing from the
  library.
- `apps/react-shared`, `apps/solid-shared`: each framework's shared app,
  never built or run on its own. `src/pages/*.tsx` has one page per scenario,
  with each input bound by hand. `src/source-probe.tsx` has the state probe.
  `src/app.tsx` exports `App`, the page for a path. Pages import the library
  from the adapter's root only.
- `apps/react16` to `apps/react19`, `apps/solid1`, `apps/solid2`: one thin
  package per major. Its `package.json` installs that major (React 16 to 18
  come from the root `react16`, `react17` and `react18` catalogs, Solid 1
  from `solid19`, the newest from the default catalog). Its `src/entry-server.tsx` and `src/entry-client.tsx`
  render and hydrate the shared `App` with that major's API: React 16 and 17
  hydrate with `ReactDOM.hydrate`, React 18 and 19 with `hydrateRoot`. Its
  `vite.config.ts` builds it. `apps/solid1` builds with `vite-plugin-solid`,
  sends the pages' `@solidjs/web` to `solid-js/web`, and sets the
  `@lunarhue/solid1` condition, under which the adapter's source is its
  `./v1` build.
- `server.ts`: the one server every app runs on. It imports the app's built
  server entry, wraps the markup in the same document and serves the client
  build.
- `vite.base.ts`: the Vite config every major shares, and `pinFramework`,
  which makes the shared app, the adapter and the renderer all import the
  major's own copy of the framework instead of the workspace's newest. React
  16.8 ships no JSX runtime, so `apps/react16` points the JSX at its own
  `src/jsx-runtime.ts`, a copy of the one in `packages/react/compat`.
  `apps/react16` and `apps/react17` also resolve with the
  `@lunarhue/react-legacy` condition through `withCondition`, as a React 16.8
  or 17 app must, so the adapter takes its fallback hooks.
- `specs/`: the Playwright specs. They find things through the contract only:
  roles, labels and test ids.
- `changed/` and `run.ts`: the changed-files command.

Every page has a state probe, `data-testid="probe"`, that holds what the
form's `get()` returns as JSON once the page is live. Specs read its values
and dirty flags with `formState(page)`.

Any page opened with `?later` gets a second root with the same content, in
`#later`. It stays server HTML until the spec dispatches `hydrateLaterEvent`
on the document. With `?later=together` both roots hydrate in one task.

## Adding a scenario

1. Add `contract/scenarios/<id>.ts`: start it with `scenario("<id>", title,
   serverView)`, then its labels, its `definition` (what `define`
   takes) and anything its pages share. Add it to the list in
   `contract/scenarios.ts` and export it from `contract/index.ts`.
2. Add `src/pages/<id>.tsx` to each shared app (`apps/react-shared`,
   `apps/solid-shared`) and put it in that app's `pages` in `src/app.tsx`. Until every app has
   it, `typecheck` fails.
3. Add `specs/<id>.spec.ts`. The server spec already checks the new page's
   server HTML and hydration from its server view.

## Adding a major

Say React 15, as `react15`:

1. If the major needs a version the workspace doesn't install, add a named
   catalog for it to the root `package.json`, such as `"react15": { "react":
   "15.7.0" }`, the way `react16` to `react18` are.
2. Add `apps/react15`, a copy of `apps/react16`: a `package.json` named
   `@lunarhue/forms-e2e-react15` that depends on `@lunarhue/forms-e2e`,
   `@lunarhue/forms-e2e-react-shared` (the shared app) and the framework
   from that catalog, a `tsconfig.json`, a `vite.config.ts` that passes
   `pinFramework` the framework's module names, and the two entries. Where
   the major's API differs, the entries and the Vite config absorb it.
   `pinFramework`'s second argument sends an import to another module, such
   as `@solidjs/web` to `solid-js/web` in `apps/solid1`, or to a file, as
   `apps/react16` does for its JSX runtime. Whatever the shared app uses
   that the major can't provide that way needs a branch in the shared app,
   as `afterHydration` is in the Solid one.
3. Add an entry to `frameworks` in `contract/frameworks.ts`: its name, a free
   port and whether it is the newest major of its framework. Add the name to
   the list in `changed/select.test.ts`.
4. Run `bun install`, then `bun run e2e:changed --framework react15`.

No spec changes. `e2e:changed` finds the new package through its
`package.json`, and the picker's tests read the list in
`contract/frameworks.ts`.

## Adding a framework

Write its shared app in `apps/<framework>-shared`: a workspace package that
depends on `@lunarhue/forms-e2e` and the adapter and exports `App` from `./app`. It
needs one page per scenario, and `typecheck` says which are missing. Then add
each major as above. Each major's package has a `build` script that writes
`dist/client/assets/client.js` and `dist/server/entry-server.js` (see
`vite.base.ts`). Its server entry exports `render` as `RenderPage` types it,
and its client entry hydrates `#app`.

## When a spec fails on one major

Don't change a spec to hide it. Add it to that major's `knownFailures` in
`contract/frameworks.ts`, keyed `<spec file> > <describe> > <title>`, with a
note on what differs. It then runs as an expected failure, and turns red once
the adapter is fixed, so the entry can go.

When it fails in one browser only, use `knownFailuresIn` instead, keyed by
the browser first. The spec still has to pass in the other browsers.
