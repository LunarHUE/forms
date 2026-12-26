# Runtime benchmark

Times the built `@lunarhue/forms-core` 0.2 through its public entry, to give the
0.3 rewrite ([#329](https://github.com/LunarHUE/forms/pull/329)) a baseline. It
reports times and sets no limits. It exits non-zero only when a form ends in the
wrong state.

From the repo root, with Node 24:

```sh
bun run --filter '@lunarhue/forms-core' build
node benchmarks/runtime/run.mjs
```

`--json` prints JSON. `--package <dir>` measures another built copy of the
package, such as one in a second worktree or an unpacked tarball.

## Forms

`simple` is one object with a `name` and a `value`. `100 rows` is an array of 100
of those objects, 200 leaves. Both use the same hand-written Standard Schema,
which requires every `name`, and the default blur timing.

## Operations

| Operation | What the clock covers |
| --- | --- |
| mount | Create a store, then read and subscribe to every leaf |
| edit | One `setValue` on the first name, with its listener. No validation runs |
| validate, invalid | An awaited `store.validate()` with the first name empty |
| validate, valid | An awaited `store.validate()` with every name filled in |
| submit | An awaited `store.submit()`, with its validation and an `onSubmit` that returns at once |

Mount has no DOM or framework in it. Every operation except mount starts from a
newly mounted store, because a second `validate()` on an unchanged form can reuse
the first result. Mounting that store is not timed.

After each sample the benchmark checks values, errors, submit results and how
often the schema, `onSubmit` and listeners ran.

## Reading the numbers

Each case runs 100 warmup samples, then 101 timed ones. A sample runs the
operation on 100 simple stores or 5 stores of 100 rows. The report gives the
median time per operation, with the 25th and 75th percentiles.

Medians move between runs. On a shared machine the 100-row submit ranged from 59
to 98 µs over three runs of one build. Run both builds several times on the same
idle machine, one at a time, before you call a difference real. The build hash in
the report covers the ESM files, so equal hashes mean the runs measured the same
code.
