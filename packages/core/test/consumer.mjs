// Run with Node after build to exercise package self-references through exports.
// During development, Bun can resolve the same imports with --conditions=@lunarhue/source.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as core from "@lunarhue/forms-core";

const { define, each, field, pipe, validate, withFeatures, withFields, withHistory, withRows, withValidation } = core;

// The CommonJS build has the same exports.
const required = createRequire(import.meta.url)("@lunarhue/forms-core");
assert.deepEqual(Object.keys(required).toSorted(), Object.keys(core).toSorted());

/** Mounts forms as the adapters do. */
function editor(save) {
  const title = field("", validate((value) => (value ? undefined : { message: "Required" })));
  const definition = withFeatures(
    pipe(define, withFields, withRows, withValidation)({
      fields: { rows: each({ title }) },
      defaultValues: { rows: [{ title: "a" }, { title: "b" }] },
      onSubmit: ({ rows }, { signal }) => save(rows.map((row) => row.title), signal),
    }),
    withHistory(),
  );
  return () => {
    const instance = definition["~mount"]();
    instance.connect();
    return instance;
  };
}

const titles = ({ form }) => form.get().values.rows.map((row) => row.title);

const mount = editor((saved) => saved);
const first = mount();
const second = mount();
const rows = first.form.rows("rows");
const [original] = rows.get().rows;
const title = rows.field(original, "title");
const changes = [];
const stop = first.form.field("rows").subscribe(() => changes.push(titles(first)));
first.form.run(() => {
  rows.move(original, 1);
  title.setValue("renamed");
});
stop();
assert.deepEqual(changes, [["b", "renamed"]]);
assert.equal(title.get().value, "renamed");
assert.equal(first.form.field("rows").get().dirty, true);
assert.equal(second.form.field("rows").get().dirty, false);
assert.deepEqual(titles(second), ["a", "b"]);
assert.deepEqual((await first.form.submit()).result, ["b", "renamed"]);

title.setValue("");
assert.equal((await first.form.submit()).status, "invalid");
assert.deepEqual(title.get().errors.map((error) => error.message), ["Required"]);

first.form.history.undo();
assert.deepEqual(titles(first), ["b", "renamed"]);
first.form.reset();
assert.equal(first.form.field("rows").get().dirty, false);
assert.deepEqual(titles(first), ["a", "b"]);
assert.equal(changes.length, 1);

// Unmount during a pending save while another instance remains usable. The
// signal aborts and the late result is dropped.
const started = Promise.withResolvers();
const pending = Promise.withResolvers();
const create = editor((saved, signal) => {
  if (saved[0] !== "slow") return saved;
  started.resolve(signal);
  return pending.promise;
});
const active = create();
const activeRows = active.form.rows("rows");
activeRows.field(activeRows.get().rows[0], "title").setValue("slow");
const attempt = active.form.submit();
const signal = await started.promise;
assert.equal((await create().form.submit()).status, "succeeded");
active.disconnect();
assert.equal(signal.aborted, true);
pending.resolve(["stale"]);
assert.equal((await attempt).status, "cancelled");
active.connect();
active.form.reset();
assert.deepEqual((await active.form.submit()).result, ["a", "b"]);
