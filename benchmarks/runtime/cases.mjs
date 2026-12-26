import assert from "node:assert/strict";

// Each case makes a fresh group of stores per sample, times one operation on
// each store and then checks the outcome. `prepare` and `verify` are untimed.
// `run` returns one result per form.

const FIRST_NAME = "row-0";

export const cases = [
  {
    name: "mount",
    fresh: false,
    run: (_, fixture) => fixture.mount(),
    verify({ form, result, fixture }) {
      assert.equal(result.leaves, fixture.leaves);
      assert.equal(result.first.peek().value, FIRST_NAME);
      assert.equal(form, undefined);
    },
    calls: { schema: 0, submit: 0, listener: 0 },
  },
  {
    name: "edit",
    fresh: true,
    run: (form) => form.first.setValue("edited"),
    verify({ form, fixture }) {
      const names = fixture.names(form.store.root.peek().value);
      assert.equal(form.first.peek().value, "edited");
      assert.deepEqual(names.slice(0, 2), ["edited", "row-1"].slice(0, names.length));
    },
    // Only the edited field's listener wakes.
    calls: { schema: 0, submit: 0, listener: 1 },
  },
  {
    name: "validate, invalid",
    fresh: true,
    async: true,
    prepare: (form) => form.first.setValue(""),
    run: (form) => form.store.validate(),
    verify({ form, result }) {
      assert.equal(result, false);
      assert.equal(form.store.peek().valid, false);
      assert.deepEqual(
        form.first.peek().errors.map((error) => error.message),
        ["Required"],
      );
    },
    calls: { schema: 1, submit: 0 },
  },
  {
    name: "validate, valid",
    fresh: true,
    async: true,
    run: (form) => form.store.validate(),
    verify({ form, result }) {
      assert.equal(result, true);
      assert.equal(form.store.peek().valid, true);
    },
    calls: { schema: 1, submit: 0 },
  },
  {
    name: "submit",
    fresh: true,
    async: true,
    run: (form) => form.store.submit(),
    verify({ form, result, fixture }) {
      assert.deepEqual(result, { status: "succeeded", result: fixture.leaves / 2 });
      assert.equal(form.store.peek().submitCount, 1);
    },
    calls: { schema: 1, submit: 1 },
  },
];

/** Runs `testCase` once on each of `size` stores and returns the milliseconds the runs took together. */
export async function sample(testCase, fixture, size) {
  const { counts } = fixture;
  const forms = Array.from({ length: size }, () => (testCase.fresh ? fixture.mount() : undefined));
  if (testCase.prepare) for (const form of forms) testCase.prepare(form);
  const results = Array.from({ length: size });
  Object.assign(counts, { schema: 0, submit: 0, listener: 0 });

  let elapsed;
  // Synchronous cases skip `await`, which would add a microtask to each run.
  if (testCase.async) {
    const start = performance.now();
    for (let i = 0; i < size; i++) results[i] = await testCase.run(forms[i], fixture);
    elapsed = performance.now() - start;
  } else {
    const start = performance.now();
    for (let i = 0; i < size; i++) results[i] = testCase.run(forms[i], fixture);
    elapsed = performance.now() - start;
  }

  for (const [name, perRun] of Object.entries(testCase.calls))
    assert.equal(counts[name], perRun * size, `${testCase.name}, ${fixture.name}: ${name} calls`);
  for (let i = 0; i < size; i++) testCase.verify({ form: forms[i], result: results[i], fixture });
  for (let i = 0; i < size; i++) (forms[i] ?? results[i]).unmount();
  return elapsed;
}
