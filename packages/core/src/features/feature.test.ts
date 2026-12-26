import { describe, expect, it, vi } from "vitest";
import { feature, type FeatureContext } from "./feature.js";
import { pipe } from "./fixtures/pipe.js";
import { addFeature, featurePlan, installFeatures } from "./plan.js";

interface Form {
  readonly id: string;
}
const base = featurePlan<Form>({ id: true });

interface Undoable {
  undo(): string;
}
const history = feature({
  name: "history",
  setup: (_context, limit: number) => {
    const entries: string[] = [];
    return { limit, entries, undo: () => entries.pop() ?? "empty" };
  },
});
const shortcuts = feature({
  name: "shortcuts",
  requires: ["history"],
  setup({ form }: FeatureContext<{ history: Undoable }>) {
    return { press: () => form.history.undo() };
  },
});

/** A planned feature as untyped code could add it. */
const planned = (name: string, requires: readonly string[] = []) => ({ name, requires, setup: () => ({}) });

const names = (plan: { readonly features: readonly { readonly name: string }[] }) => plan.features.map(({ name }) => name);

describe("installFeatures", () => {
  it("puts each API on the given form and passes the factory's arguments to setup", () => {
    const made = { id: "a" };
    const form = installFeatures(pipe(base, history(5), shortcuts()), made);
    expect(form).toBe(made);
    expect(form.id).toBe("a");
    expect(form.history.limit).toBe(5);
    form.history.entries.push("typed");
    expect(form.shortcuts.press()).toBe("typed");
  });

  it("runs setup once for each instance and shares no state between them", () => {
    const setup = vi.fn<() => { seen: Set<string> }>(() => ({ seen: new Set() }));
    const plan = pipe(base, feature({ name: "log", setup })());
    expect(setup).not.toHaveBeenCalled();
    const a = installFeatures(plan, { id: "a" });
    const b = installFeatures(plan, { id: "b" });
    expect(setup).toHaveBeenCalledTimes(2);
    a.log.seen.add("a");
    expect(b.log.seen.size).toBe(0);
  });

  it("takes any feature whose API fits the requirement", () => {
    const journal = feature({ name: "history", setup: () => ({ undo: () => "journal" }) });
    expect(installFeatures(pipe(base, journal(), shortcuts()), { id: "a" }).shortcuts.press()).toBe("journal");
  });

  it("refuses to replace a member before any setup runs, inherited ones included", () => {
    const setup = vi.fn<() => object>(() => ({}));
    const plan = pipe(base, feature({ name: "first", setup })(), feature({ name: "reset", setup })());
    class Resettable {
      readonly id = "a";
      reset(): void {}
    }
    expect(() => installFeatures(plan, new Resettable())).toThrow('Feature "reset" would replace a member of the form.');
    expect(setup).not.toHaveBeenCalled();
  });

  it("refuses to install twice on one form", () => {
    const plan = pipe(base, history(1));
    const form = installFeatures(plan, { id: "a" });
    expect(() => installFeatures(plan, form)).toThrow('Feature "history" would replace');
  });

  it("keeps an installed API from being replaced", () => {
    const form = installFeatures(pipe(base, history(1)), { id: "a" });
    expect(() => Object.assign(form, { history: undefined })).toThrow(TypeError);
  });
});

describe("feature plans", () => {
  it("extends one prefix into separate plans without changing it", () => {
    const prefix = pipe(base, history(1));
    const left = pipe(prefix, shortcuts());
    const right = pipe(prefix, feature({ name: "autosave", setup: () => ({}) })());
    expect(names(base)).toEqual([]);
    expect(names(prefix)).toEqual(["history"]);
    expect(names(left)).toEqual(["history", "shortcuts"]);
    expect(names(right)).toEqual(["history", "autosave"]);
    expect(Object.isFrozen(prefix)).toBe(true);
    expect(Object.isFrozen(prefix.features)).toBe(true);
    expect(Object.isFrozen(prefix.features[0])).toBe(true);
  });

  it("refuses a requirement that is missing or comes later", () => {
    const message = 'Feature "shortcuts" requires "history". Add "history" before it.';
    expect(() => addFeature(base, planned("shortcuts", ["history"]))).toThrow(message);
    expect(() => addFeature(addFeature(base, planned("shortcuts", ["history"])), planned("history"))).toThrow(message);
  });

  it("refuses a duplicate name", () => {
    expect(() => addFeature(pipe(base, history(1)), planned("history"))).toThrow('Feature "history" is already in this form.');
  });

  it.each(["id", "then", "__proto__", "constructor", "toString"])("refuses the reserved name %s", (name) => {
    expect(() => addFeature(base, planned(name))).toThrow(`Feature name "${name}" is reserved.`);
  });
});
