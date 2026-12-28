import { describe, expectTypeOf, it } from "vitest";
import { feature, type FeatureContext } from "../feature.js";
import { pipe } from "../../define/pipe.js";
import { featurePlan, installFeatures } from "../plan.js";

interface Form {
  readonly id: string;
  reset(): void;
}
declare const made: Form;
declare const choice: "history" | "dirty";
const base = featurePlan<Form>({ id: true, reset: true });

interface Undoable {
  undo(): void;
}
const history = feature({
  name: "history",
  setup: (_context, options: { readonly limit: number }) => ({ undo() {}, redo() {}, limit: options.limit }),
});
const dirty = feature({ name: "dirty", setup: () => ({ changed: true }) });
const shortcuts = feature({
  name: "shortcuts",
  requires: ["history"],
  setup({ form }: FeatureContext<{ history: Undoable }>, key: string, ...more: number[]) {
    expectTypeOf(form.history).toEqualTypeOf<Undoable>();
    // @ts-expect-error Only the declared requirement is typed, not history's whole API.
    void form.history.redo;
    // @ts-expect-error The context has only the features it requires.
    void form.dirty;
    return { key, count: more.length };
  },
});

describe("feature types", () => {
  it("infers the arguments and the API at form[name]", () => {
    expectTypeOf(history).parameters.toEqualTypeOf<[options: { readonly limit: number }]>();
    expectTypeOf(dirty).parameters.toEqualTypeOf<[]>();
    expectTypeOf(shortcuts).parameters.toEqualTypeOf<[key: string, ...more: number[]]>();
    // @ts-expect-error The options are required.
    history();

    const form = installFeatures(pipe(base, history({ limit: 5 }), dirty(), shortcuts("z", 1)), made);
    expectTypeOf(form.id).toEqualTypeOf<string>();
    expectTypeOf(form.history.limit).toEqualTypeOf<number>();
    expectTypeOf<typeof form.history.redo>().toEqualTypeOf<() => void>();
    expectTypeOf(form.dirty).toEqualTypeOf<{ changed: boolean }>();
    expectTypeOf(form.shortcuts).toEqualTypeOf<{ key: string; count: number }>();
    // @ts-expect-error Nothing installed it.
    void form.autosave;
    // @ts-expect-error An installed API can't be replaced.
    form.dirty = { changed: false };
  });

  it("types a plan extended from a prefix without changing the prefix", () => {
    const prefix = pipe(base, history({ limit: 1 }));
    expectTypeOf(installFeatures(pipe(prefix, dirty()), made)).toHaveProperty("dirty");
    expectTypeOf(installFeatures(pipe(prefix, shortcuts("z")), made)).not.toHaveProperty("dirty");
    expectTypeOf(installFeatures(prefix, made)).not.toHaveProperty("dirty");
  });

  it("checks a step called without a pipe", () => {
    expectTypeOf(installFeatures(dirty()(base), made).dirty.changed).toEqualTypeOf<boolean>();
    // @ts-expect-error history is missing.
    shortcuts("z")(base);
  });

  it("needs each requirement earlier in the pipe", () => {
    expectTypeOf(installFeatures(pipe(base, history({ limit: 1 }), shortcuts("z")), made).shortcuts.key).toEqualTypeOf<string>();
    // @ts-expect-error history is missing.
    pipe(base, shortcuts("z"));
    // @ts-expect-error Another feature doesn't stand in for history.
    pipe(base, dirty(), shortcuts("z"));
    // @ts-expect-error history comes after the feature that needs it.
    pipe(base, shortcuts("z"), history({ limit: 1 }));
  });

  it("compares a requirement by type", () => {
    const journal = feature({ name: "history", setup: () => ({ undo: (): string => "undone", entries: 0 }) });
    const form = installFeatures(pipe(base, journal(), shortcuts("z")), made);
    // The form keeps the substitute's own API.
    expectTypeOf(form.history).toEqualTypeOf<{ undo: () => string; entries: number }>();
    const log = feature({ name: "history", setup: () => ({ entries: 0 }) });
    // @ts-expect-error This history has no undo.
    pipe(base, log(), shortcuts("z"));
    const strict = feature({ name: "history", setup: () => ({ undo: (_steps: number) => {} }) });
    // @ts-expect-error This undo needs an argument the requirement doesn't pass.
    pipe(base, strict(), shortcuts("z"));
  });

  it("checks every requirement when there are several", () => {
    const save = feature({
      name: "save",
      requires: ["dirty", "history"],
      setup: ({ form }: FeatureContext<{ dirty: { changed: boolean }; history: Undoable }>) => form.dirty.changed,
    });
    const form = installFeatures(pipe(base, dirty(), history({ limit: 1 }), save()), made);
    expectTypeOf(form.save).toEqualTypeOf<boolean>();
    // @ts-expect-error history is missing.
    pipe(base, dirty(), save());
  });

  it("refuses a name that is taken or reserved", () => {
    // @ts-expect-error history is already planned.
    pipe(base, history({ limit: 1 }), history({ limit: 2 }));
    const reset = feature({ name: "reset", setup: () => ({}) });
    // The name is free on another form.
    expectTypeOf(installFeatures(pipe(featurePlan<{ id: string }>({ id: true }), reset()), { id: "a" })).toHaveProperty("reset");
    // @ts-expect-error The form has its own reset.
    pipe(base, reset());
    // @ts-expect-error A form with `then` would be awaited.
    feature({ name: "then", setup: () => ({}) });
    // @ts-expect-error Every object has toString.
    feature({ name: "toString", setup: () => ({}) });
    // @ts-expect-error One installation cannot supply both keys of a union.
    feature({ name: choice, setup: () => ({}) });
    const wide: string = "history";
    // @ts-expect-error A wide name would type every key of the form.
    feature({ name: wide, setup: () => ({}) });
  });

  it("needs requires and the context to name the same features", () => {
    const both = feature({
      name: "a",
      requires: ["dirty", "history"],
      setup: (_context: FeatureContext<{ history: Undoable; dirty: object }>) => ({}),
    });
    expectTypeOf(both).parameters.toEqualTypeOf<[]>();
    // @ts-expect-error requires is missing.
    feature({ name: "a", setup: (_context: FeatureContext<{ history: Undoable }>) => ({}) });
    feature({
      name: "a",
      // @ts-expect-error dirty isn't in the context.
      requires: ["history", "dirty"],
      setup: (_context: FeatureContext<{ history: Undoable }>) => ({}),
    });
    // @ts-expect-error requires leaves out dirty.
    feature({
      name: "a",
      requires: ["history"],
      setup: (_context: FeatureContext<{ history: Undoable; dirty: object }>) => ({}),
    });
  });

  it("needs every member of the form reserved", () => {
    expectTypeOf(featurePlan<Form>).parameters.toEqualTypeOf<[{ readonly id: true; readonly reset: true }]>();
    // @ts-expect-error reset is missing.
    featurePlan<Form>({ id: true });
  });
});
