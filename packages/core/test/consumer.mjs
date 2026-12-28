// Run with Node after build to exercise package self-references through exports.
// During development, Bun can resolve the same imports with --conditions=@lunarhue/source.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as core from "@lunarhue/forms-core";

const { define, each, field, merge, pipe, validate, withFeatures, withFields, withHistory, withRows, withSchema, withValidation } = core;

// The CommonJS build has the same exports.
const required = createRequire(import.meta.url)("@lunarhue/forms-core");
assert.deepEqual(Object.keys(required).toSorted(), Object.keys(core).toSorted());

// Each package's development errors name a guide that its tarball has at that path.
for (const [name, file] of [["core", "misuse"], ["react", "problem"], ["solid", "misuse"]]) {
  const dir = fileURLToPath(new URL(`../../${name}/`, import.meta.url));
  const guide = `skills/forms-${name}/SKILL.md`;
  const { stdout } = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: dir, encoding: "utf8" });
  assert.ok(JSON.parse(stdout)[0].files.some(({ path }) => path === guide), `${name} packs ${guide}`);
  assert.match(readFileSync(`${dir}${guide}`, "utf8"), new RegExp(`^---\\nname: forms-${name}\\ndescription: `));
  for (const format of ["esm", "cjs"]) {
    const built = readFileSync(`${dir}dist/${format}/${file}.js`, "utf8");
    assert.ok(built.includes(`node_modules/@lunarhue/forms-${name}/${guide}`), `${name} ${format} names ${guide}`);
  }
}

for (const api of [core, required]) {
  const address = api.fieldset({ city: api.field("Oslo") });
  const contact = api.withFields(api.define)({ fields: { home: address, work: address } });
  const instance = contact["~mount"]();
  const home = instance.form.field("home").field("city");
  home.setValue("Paris");
  assert.deepEqual(instance.form.get().values, { home: { city: "Paris" }, work: { city: "Oslo" } });
  instance.dispose();
}

// Each reader comes from its own entry, in both formats, and works with the root entry's `withSchema` and `merge`.
for (const load of [(entry) => import(entry), createRequire(import.meta.url)]) {
  const { parseForm, file, multiple, text } = await load("@lunarhue/forms-core/native");
  const parse = parseForm({ upload: file(), tags: multiple(), q: text() });
  const data = new FormData();
  data.append("upload", new Blob(), "");
  assert.equal(parse(data).upload, undefined);
  data.set("upload", new Blob(), "empty.txt");
  data.append("q", new Blob(), "file");
  data.append("tags", new Blob(), "file");
  data.append("tags", "text");
  assert.deepEqual(parse(data), { upload: data.get("upload"), tags: ["text"], q: "" });

  const { zodReader } = await load("@lunarhue/forms-core/zod");
  const { valibotReader } = await load("@lunarhue/forms-core/valibot");
  const { z } = await load("zod");
  const v = await load("valibot");
  const checked = pipe(define, withFields, withValidation);
  const office = withSchema(zodReader)(checked)({ fields: { address: core.fieldset({ city: field("Oslo", z.string()) }) } });
  const mounted = office["~mount"]();
  assert.equal(mounted.form.field("address").field("city").get().value, "Oslo");
  mounted.dispose();
  const zod = withSchema(zodReader)(checked)({ fields: merge(z.object({ name: z.string(), role: z.string().default("user") }), { terms: field(true) }), defaultValues: { name: "Ada" }, onSubmit: (values) => values });
  const valibot = withSchema(valibotReader)(checked)({ fields: merge(v.object({ name: v.string(), role: v.optional(v.string(), "user") }), { terms: field(true) }), defaultValues: { name: "Ada" }, onSubmit: (values) => values });
  for (const definition of [zod, valibot]) {
    const values = { name: "Ada", role: "user", terms: true };
    assert.deepEqual(definition.resolve().defaultValues, values);
    const instance = definition["~mount"]();
    assert.deepEqual((await instance.form.submit()).result, values);
    instance.dispose();
  }
}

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
