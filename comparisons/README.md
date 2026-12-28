# Comparing React forms

Four scenarios each have five implementations: LunarHUE Forms, TanStack Form, React Hook Form, Formisch and native HTML with JavaScript.

| Folder | Docs page |
| --- | --- |
| `login` | `/react/comparisons/login` |
| `registration` | `/react/comparisons/registration` |
| `account-settings` | `/react/comparisons/account-settings` |
| `invoice` | `/react/comparisons/invoice` |
| `search` | `/react/comparisons/search` |

`search` has the four React libraries and two `server.ts` files that answer a GET form, one with `@lunarhue/forms-core/native` and one with `URLSearchParams`.

Outside `search`, each implementation owns its form logic and markup. The five in a scenario share its mock server, its stylesheet and the same browser test in [`apps/docs/tests`](../apps/docs/tests). Use fictional details. The login mock refuses `locked@example.com` and accepts any other valid email and nonempty password.

`business-app` is separate. It is one app with eight form pages, built with LunarHUE Forms, TanStack Form and React Hook Form. [Its section](#the-business-app) covers the build and the measurements.

From the workspace root, run `bun run comparisons:build` after installing the workspace dependencies. This builds the local packages, type checks the comparisons and writes independent production previews under `apps/docs/public/comparisons/{scenario}`. It then builds the business app. `bun run --cwd apps/docs build` runs the same command first, so the docs deploy includes both. Run `bun run --cwd apps/docs dev` and open a page from the table. Rebuild the comparisons after changing an implementation or the library.

To rebuild one scenario against packages you have already built, run `bun run --cwd comparisons build registration`. It accepts several names and never builds the business app. A running docs dev server picks up the new files, so reload the page.

## Adding a scenario

Add the folder and its title to [`scenarios.ts`](scenarios.ts), and the folder to `include` in [`tsconfig.json`](tsconfig.json). The build and the docs read these files:

- `react/{lunarhue,tanstack,rhf,formisch}/App.tsx`, each with a default export
- `native/app.js`, which renders into `#root`
- `shared/server.ts` and `shared/styles.css`

Then add the page:

1. Copy `LoginComparison.astro` in [`apps/docs/src/components/comparisons`](../apps/docs/src/components/comparisons) to `{Name}Comparison.astro` and change its scenario and title. Add `tall` if the form needs more room.
2. Add `apps/docs/src/content/docs/comparisons/{scenario}.mdx`. Import that component and put `<{Name}Comparison />` on its own line. The Markdown copy of the page turns the tag into a link.

[The docs README](../apps/docs/README.md#comparison-pages) lists the pieces a page is made of.

The build renders each React `App` once on the server and puts the result in the preview's HTML, so the form shows before its script loads. `App.tsx` must therefore render without `window`. The `search` versions read the URL, so they skip this step.

## The search scenario

This is a deliberately favorable case for native GET. The form has nothing to check while somebody types, and its state belongs in the URL.

- `get/{readers,plain}/server.ts` each export `readFilters` and a `GET` that takes a `Request` and returns a `Response`.
- `react/*/App.tsx` each hold a form. `shared/client.tsx` keeps the search in the URL and lists the trails for all four.
- `shared/trails.ts` holds the trails and the filtering for all six.
- `shared/page.ts` renders the HTML for both GET versions. The page has no script.
- `shared/preview.ts` stands in for the server in the docs, which are static. The form still submits with GET and the browser loads the new URL. The script then calls `GET` with that URL and shows the page it returns.

`server.test.ts` checks that both GET versions read the same values and return the same HTML. The [browser test](../apps/docs/tests/search-comparison.spec.ts) runs the same steps against all six previews. It also serves both `GET` functions over HTTP to a browser with JavaScript turned off.

The build writes two files. `sizes.json` has the browser bundles of the React versions, measured as in the other scenarios. `server-sizes.json` has the server code of the GET versions and, as `preview`, the script the docs load in place of a server. Don't compare numbers from one file with the other. The docs page shows them under separate **Native GET** and **React** tabs.

## The business app

- `app/` holds what every version shares: the shell, navigation, mock API, models and field markup.
- `implementations/{lunarhue,tanstack,rhf}/` each hold one file per page, named after the page IDs in [`config.ts`](business-app/scripts/config.ts), plus their own helpers. They may import from `app/` but not from each other.
- `scripts/` holds the build, the measurements and their tests.

Run these from the workspace root:

| Command | What it does |
| --- | --- |
| `bun run comparisons:build` | Builds the packages, then every scenario and the business app |
| `bun run --cwd comparisons build:business-app` | Builds only the business app, against packages you have already built |
| `bun run --cwd comparisons build:business-app /tmp/business-app` | Same, but writes to another folder. Use an absolute path |
| `bun run --cwd comparisons typecheck` | Checks the scenarios, `app/`, `implementations/` and `scripts/` |
| `bun run test --project @lunarhue/forms-business-app` | Tests the build and measurements on a small app in a temporary folder |

The root `bun run test` includes those tests. They need no package build.

The build writes a runnable copy of each full app to `apps/docs/public/comparisons/business-app/{library}` and every measurement to `metrics.json` beside them. It stops if a package's `dist` is missing or older than its source.

### How it measures

Each library gets nine production builds. The first is the app shell with no pages, built once and shared by all three. Each later build adds one page in the order of `PAGE_IDS`, so the numbers show what the next form costs. Every page is a lazy import.

| Field | What it counts |
| --- | --- |
| `total` | All JavaScript in the build, each file once |
| `startup` | The entry and the files it imports statically |
| `firstVisit` | `startup`, the login page and the login page's static imports |
| `css` | The stylesheet, which no JavaScript number includes |
| `full.pages[].directVisit` | What the browser downloads when it opens that page first, `startup` included |

All of them include React. Each file is compressed on its own, with gzip level 6 and Brotli quality 11, and the sizes are then added up. The versions of React, Vite, Node and the compression libraries are in `metrics.json`.

The build fails if one version loads another library, another implementation or a page it should not include yet. It also fails if a page is not in a lazy chunk of its own, or if LunarHUE loads from source instead of `dist`.

`source` lists the files in `implementations/{library}` by the pages that import them. `reusable` has the files that two or more pages use. Each entry in `pages` has the page file and the helpers that only it uses. `libraryImports` names everything imported from the form library, and `unused` has files that no page imports. The build fails if a file imports from outside its own folder and `app/`, even for a type.

Don't compare these numbers with `sizes.json`. The scenarios bundle one form into one script, and this app splits its code by page.

## Reading the sizes

This section covers `sizes.json`.

The React builds share an entry point. All five in a scenario use the same mock server. Formisch includes Valibot in **App + forms** and **Total**. The native baseline includes its markup in JavaScript and uses the same measurement for all three sizes. **App** excludes the framework and form library. **App + forms** includes the app, the form library and its dependencies. **Total** includes React and React DOM as well. Each build is minified independently. Gzip and Brotli sizes measure JavaScript only and exclude the documentation viewer and CSS.

Compare **App + forms** to estimate the cost on a page that already loads React. Avoid subtracting compressed sizes to claim an exact package weight. Minification and compression depend on the surrounding code.
