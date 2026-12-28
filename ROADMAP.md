# Roadmap to `1.0.0`

This lists the open work before `1.0.0`, grouped by GitHub milestone. It has no dates, and an open issue is not a promise. [STABILITY.md](STABILITY.md) has the versioning policy.

Many of these issues were written for the 0.2 plugin API, which 0.3 removes. Check an issue against the [0.3 reference](apps/docs/src/content/docs/reference/api.mdx) before you start on it.

## `0.3.0`

0.3 replaces the form factories and plugin host with definitions built from steps. Core, React and Solid release together. The [migration guide](apps/docs/src/content/docs/migration.mdx) covers the move from 0.2.

The rewrite covers part of these issues. What is left in each needs a decision to finish, move or close it.

| Issue | In 0.3 | Not in 0.3 |
| --- | --- | --- |
| [#305](https://github.com/LunarHUE/forms/issues/305) Adapter boundary | `@lunarhue/forms-core/adapter` exists | Adapters still re-export all of core with `export *` |
| [#306](https://github.com/LunarHUE/forms/issues/306) Submit model | Every result has its `intent`, and `withAutosave` saves without changing the form's status | React 19 `<form action>` support |
| [#307](https://github.com/LunarHUE/forms/issues/307) Types and contracts | `describedBy` in both adapters | Decisions on tuples and class instances such as `Temporal` |
| [#263](https://github.com/LunarHUE/forms/issues/263) Plain string errors | | Checks and `reject` take `{ message }` objects only |
| [#308](https://github.com/LunarHUE/forms/issues/308) Satellite packages | The fixed version group has only core, React and Solid | |
| [#309](https://github.com/LunarHUE/forms/issues/309) React Hook Form comparisons | Comparison pages in the docs | |
| [#310](https://github.com/LunarHUE/forms/issues/310) Trying it out | `llms.txt` and `llms-full.txt` | shadcn/ui registry and StackBlitz templates |

## `0.4.0`

- Validation warnings that don't block a submit ([#134](https://github.com/LunarHUE/forms/issues/134))
- An unsaved-changes guard ([#135](https://github.com/LunarHUE/forms/issues/135))
- Parsing a submission on the server from the form's definition ([#136](https://github.com/LunarHUE/forms/issues/136))
- HTML input constraints from a schema ([#138](https://github.com/LunarHUE/forms/issues/138))
- Keeping input typed before hydration on controlled forms ([#302](https://github.com/LunarHUE/forms/issues/302)). Text inputs already do this through `textProps`, `useTextRef` and `createTextRef`.
- A Solid 2 guide with Kobalte and server actions ([#311](https://github.com/LunarHUE/forms/issues/311))

Autosave ([#137](https://github.com/LunarHUE/forms/issues/137)) is also in this milestone, but 0.3 already has it as `withAutosave`.

## `0.5.0`

- An audit of edge cases before the API freeze, such as unions, hidden fields, optional arrays, `File` and `Date` ([#313](https://github.com/LunarHUE/forms/issues/313))
- Migration guides from React Hook Form, TanStack Form and Formik ([#312](https://github.com/LunarHUE/forms/issues/312))

## `1.0.0`

A release candidate comes first and takes only fixes. `1.0.0` follows once a candidate needs no API changes ([#314](https://github.com/LunarHUE/forms/issues/314)).

## No milestone

- Native forms backed by the DOM ([#301](https://github.com/LunarHUE/forms/issues/301)). `@lunarhue/forms-core/native` covers reading values on submit.
- Shorter internal property names in builds ([#188](https://github.com/LunarHUE/forms/issues/188))
- [#258](https://github.com/LunarHUE/forms/issues/258) and [#259](https://github.com/LunarHUE/forms/issues/259) are about `/mini`, which 0.3 removes.

There is no Vue adapter in the repository.
