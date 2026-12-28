import { describe, expect, it, onTestFinished } from "vitest";
import { define } from "../define/define.js";
import { withFeatures, withRebase, withStoreRebase } from "../define/feature-steps.js";
import type { InputOf } from "../define/definition.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withRows } from "../define/with-rows.js";
import { each } from "../fields/each.js";
import { field } from "../fields/field.js";
import type { BindOptions as StoreBinding } from "./bind.js";
import type { RebaseConflict, RebaseDecision } from "./rebase-plan.js";
import { rebaseRows } from "./rebase-rows.js";

const flat = define({ defaultValues: { name: "a", address: { city: "c", zip: "1" }, tags: ["x", "y"] } });
const team = pipe(define, withFields, withRows)({ fields: { name: field(""), members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) }, defaultValues: { name: "a", members: [{ id: "1", name: "Ada" }] } });
const store = { get: () => ({ name: "a", members: [{ id: "1", name: "Ada" }] }), set: () => {}, subscribe: () => () => {} };

describe("a rebase step without `rebaseRows`", () => {
  it("refuses a form with rows, so that an upgrade can't quietly stop merging them", () => {
    // @ts-expect-error This form has rows.
    expect(() => withRebase()(team)["~mount"]()).toThrow("This form has rows. Give `rebaseRows` to its rebase step.");
    // @ts-expect-error This form has rows.
    expect(() => withStoreRebase(store)(team)["~mount"]()).toThrow("This form has rows.");
    // @ts-expect-error This form has rows.
    expect(() => withFeatures(team, withRebase())["~mount"]()).toThrow("This form has rows.");
  });

  it("is refused in turn by a form without rows", () => {
    // @ts-expect-error This form has no rows.
    expect(() => withRebase(rebaseRows)(flat)["~mount"]()).toThrow("`rebaseRows` is for a form with `withRows`.");
    const flatStore = { get: () => ({ name: "a" }), set: () => {}, subscribe: () => () => {} };
    // @ts-expect-error This form has no rows.
    expect(() => withStoreRebase(flatStore, { rows: rebaseRows })(define({ defaultValues: { name: "a" } }))["~mount"]()).toThrow("`rebaseRows` is for a form with `withRows`.");
  });

  it("mounts each kind with its own step", () => {
    expect(withRebase(rebaseRows)(team)["~mount"]().form.rebase).toBeTypeOf("function");
    expect(withStoreRebase(store, { rows: rebaseRows })(team)["~mount"]().form.rebase).toBeTypeOf("function");
    expect(withRebase()(flat)["~mount"]().form.rebase).toBeTypeOf("function");
  });
});

const mountTeam = (binding: StoreBinding<InputOf<typeof team>>, resolve?: (conflict: RebaseConflict) => RebaseDecision) =>
  withStoreRebase(binding, { rows: rebaseRows, resolve })(team)["~mount"]();

/** A store that changes the name and Ada's, after the user edited both. Returns what the form then has. */
const changed = (resolve?: (conflict: RebaseConflict) => RebaseDecision) => {
  let value: InputOf<typeof team> = { name: "a", members: [{ id: "1", name: "Ada" }] };
  const listeners = new Set<() => void>();
  const { form, connect, dispose } = mountTeam({
    get: () => value,
    set: () => {},
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  }, resolve);
  onTestFinished(dispose);
  connect();
  const [ada] = form.rows("members").get().rows;
  if (!ada) throw new Error("No row.");
  form.field("name").setValue("mine");
  form.rows("members").field(ada, "name").setValue("Augusta");
  value = { name: "theirs", members: [{ id: "1", name: "Ada L." }, { id: "2", name: "Bob" }] };
  for (const listener of listeners) listener();
  return form.get().values;
};

describe("withStoreRebase's second argument", () => {
  it("keeps dirty cells and takes the rest without `resolve`", () => {
    expect(changed()).toEqual({ name: "mine", members: [{ id: "1", name: "Augusta" }, { id: "2", name: "Bob" }] });
  });

  it("asks `resolve` about cells next to `rows`", () => {
    expect(changed(({ path }) => (path.length === 1 ? "keep" : "take")))
      .toEqual({ name: "mine", members: [{ id: "1", name: "Ada L." }, { id: "2", name: "Bob" }] });
  });

  it.each([
    ["a function", () => "take" as const],
    ["an option", { resolve: () => "take" as const }],
  ])("takes a flat form's resolver as %s", (_name, resolver) => {
    let value = { name: "a" };
    const listeners = new Set<() => void>();
    const binding: StoreBinding<{ name: string }> = { get: () => value, set: () => {}, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
    const { form, connect, dispose } = withStoreRebase(binding, resolver)(define({ defaultValues: { name: "" } }))["~mount"]();
    onTestFinished(dispose);
    connect();
    form.field("name").setValue("mine");
    value = { name: "theirs" };
    for (const listener of listeners) listener();
    expect(form.get().values).toEqual({ name: "theirs" });
  });
});

const shape = () => ({ fields: { name: field(""), city: field("") }, defaultValues: { name: "a", city: "c" } });

// A form whose fields are declared but has no `each` mounts with either step, so the two can be compared.
describe("a form with `withRows` and no `each` field", () => {
  const decisions: [string, (conflict: RebaseConflict) => RebaseDecision][] = [
    ["take", () => "take"],
    ["keep", () => "keep"],
    ["keep dirty", ({ dirty }) => (dirty ? "keep" : "take")],
    ["a value", ({ path }) => ({ value: path.join(".") })],
  ];
  it.each(decisions)("rebases alike with and without `rebaseRows`: %s", (_name, resolve) => {
    const run = (form: ReturnType<ReturnType<typeof mountFlat>["~mount"]>["form"]) => {
      form.field("name").setValue("mine");
      form.field("city").setErrors({ message: "No such city" });
      const asked: RebaseConflict[] = [];
      const result = form.rebase({ name: "theirs", city: "d" }, (conflict) => (asked.push(conflict), resolve(conflict)));
      const { values, baseline, dirty, errors, issues, touched } = form.get();
      return { result, asked, values, baseline, dirty, errors, issues, touched };
    };
    const mountFlat = () => withRebase()(pipe(define, withFields)(shape()));
    const withRowsStep = withRebase(rebaseRows)(pipe(define, withFields, withRows)(shape()));
    expect(run(withRowsStep["~mount"]().form)).toEqual(run(mountFlat()["~mount"]().form));
  });
});
