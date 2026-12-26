// Run with Node after build to exercise package self-references through exports.
// During development, Bun can resolve the same imports with --conditions=@lunarhue/source.
import assert from "node:assert/strict";
import { createFormsCore } from "@lunarhue/forms-core";
import { arrays, dirty } from "@lunarhue/forms-core/plugins";

// Keep public API wiring here so the scenarios below can run across the rewrite.
function editor(save) {
  const definition = createFormsCore({ plugins: [arrays(), dirty()] }).define({
    defaultValues: { rows: [{ title: "a" }, { title: "b" }] },
    onSubmit: ({ rows }, { signal }) => save(rows.map((row) => row.title), signal),
  });
  return () => {
    const form = definition.createStore();
    const rows = form.root.at("rows");
    return {
      changed: () => form.root.peek().dirty,
      titles: () => rows.peek().value.map((row) => row.title),
      row(index) {
        const title = rows.item(rows.peek().keys[index]).at("title");
        return { read: () => title.peek().value, rename: (value) => title.setValue(value) };
      },
      move: (from, to) => rows.move(from, to),
      subscribe: (notify) => form.subscribe(rows.path, notify),
      batch: (run) => form.batch(run),
      submit: () => form.submit(),
      settlement: () => form.getFormSnapshot().submission,
      reset: () => form.reset(),
    };
  };
}

const mount = editor((titles) => titles);
const first = mount();
const second = mount();
const original = first.row(0);
const changes = [];
const stop = first.subscribe(() => changes.push(first.titles()));
first.batch(() => {
  first.move(0, 1);
  original.rename("renamed");
});
stop();
assert.deepEqual(changes, [["b", "renamed"]]);
assert.equal(original.read(), "renamed");
assert.equal(first.changed(), true);
assert.equal(second.changed(), false);
assert.deepEqual(second.titles(), ["a", "b"]);
assert.deepEqual((await first.submit()).result, ["b", "renamed"]);
first.reset();
assert.equal(first.changed(), false);
assert.deepEqual(first.titles(), ["a", "b"]);
assert.equal(changes.length, 1);

// Reset a pending save while another instance remains usable. Completion of
// the abandoned attempt must never overwrite a later submission.
const started = Promise.withResolvers();
const pending = Promise.withResolvers();
const create = editor((titles, signal) => {
  if (titles[0] !== "slow") return titles;
  started.resolve(signal);
  return pending.promise;
});
const active = create();
active.row(0).rename("slow");
const attempt = active.submit();
assert.equal(active.submit(), attempt);
const signal = await started.promise;
assert.equal((await create().submit()).status, "succeeded");
active.reset();
assert.equal(signal.aborted, true);
assert.equal(active.settlement().status, "idle");
const latest = await active.submit();
assert.equal(latest.status, "succeeded");
pending.resolve(["stale"]);
await attempt;
assert.equal(active.settlement(), latest);
