import { expectTypeOf, it } from "vitest";
import {
  type CheckFeature,
  define,
  field,
  fieldTiming,
  type HeadlessForm,
  type History,
  type InputOf,
  type MountableDefinition,
  pipe,
  withFeature,
  withFeatures,
  withFields,
  withHistory,
  withPersist,
  withRebase,
  withTimedValidation,
} from "../../index.js";

it("infers the feature API and rejects collisions", () => {
  const note = define({ defaultValues: { title: "Draft" } });
  const titled = withFeature(note, "title", (form) => () => form.get().values.title);
  expectTypeOf(titled["~mount"]().form.title).toEqualTypeOf<() => string>();
  // @ts-expect-error already installed
  withFeature(titled, "title", () => 0);
  // @ts-expect-error form member
  withFeature(note, "submit", () => 0);
  // @ts-expect-error thenable
  withFeature(note, "then", () => 0);
  // @ts-expect-error lifecycle resource
  withFeature(note, "connection", () => 0);
});

const withClear = withFeature("clear", (form: Pick<HeadlessForm<{ title: string }, unknown>, "field" | "get">) => () => form.field("title").setValue(""));
const withUndoAll = withFeature("undoAll", ({ history }: { readonly history: History }) => () => { while (history.undo()); });
const withValues = <D extends MountableDefinition>(definition: D & CheckFeature<"values", D>) =>
  withFeature<D, "values", () => InputOf<D>>(definition, "values", (form) => () => form.get().values);
const note = define({ defaultValues: { title: "", stars: 0 }, onSubmit: async (values) => values.stars });

it("adds a reusable step to any definition whose form fits", () => {
  const timed = pipe(define, withFields, withTimedValidation(fieldTiming()))({ fields: { title: field("") } });
  expectTypeOf(withClear(note)["~mount"]().form.clear).toEqualTypeOf<() => void>();
  expectTypeOf(withClear(timed)["~mount"]().form.field("title").pending.get()).toEqualTypeOf<boolean>();
  // @ts-expect-error the form has no title
  withClear(define({ defaultValues: { name: "" } }));
  // @ts-expect-error the title is a number
  withClear(define({ defaultValues: { title: 1 } }));
  // @ts-expect-error history is missing
  withUndoAll(note);
  // @ts-expect-error history comes later
  withFeatures(note, withUndoAll, withHistory());
  // @ts-expect-error already installed
  withFeatures(note, withClear, withClear);
  // @ts-expect-error form member
  withFeature("submit", () => 0)(note);
  // @ts-expect-error thenable
  withFeature("then", () => 0);
  // @ts-expect-error lifecycle resource
  withFeature("journal", () => 0);
});

it("types a generic feature from each form", () => {
  expectTypeOf(withValues(note)["~mount"]().form.values()).toEqualTypeOf<{ title: string; stars: number }>();
  expectTypeOf(withValues(define({ defaultValues: { age: 1 } }))["~mount"]().form.values()).toEqualTypeOf<{ age: number }>();
  // @ts-expect-error already installed
  withValues(withValues(note));
});

it("takes ten steps, and more in another call", () => {
  const ten = withFeatures(note, withHistory(), withRebase(), withPersist("note"), withClear, withUndoAll, withValues, withFeature("a", () => 1), withFeature("b", () => "b"), withFeature("c", () => true), withFeature("d", () => "d" as const));
  const { form } = withFeatures(ten, withFeature("e", (given: { readonly a: number }) => given.a))["~mount"]();
  expectTypeOf(form.values().stars).toEqualTypeOf<number>();
  expectTypeOf(form.history).toEqualTypeOf<History>();
  expectTypeOf([form.a, form.e]).toEqualTypeOf<number[]>();
  expectTypeOf(form.d).toEqualTypeOf<"d">();
});

it("leaves out a feature whose setup returns nothing", () => {
  const logged = withFeature(note, "log", (_form, onConnect) => { onConnect(() => () => {}); });
  const { form } = logged["~mount"]();
  expectTypeOf<keyof typeof form>().toEqualTypeOf<keyof HeadlessForm<{ title: string; stars: number }, number>>();
  // @ts-expect-error already installed
  withFeature(logged, "log", () => 0);
  const { form: reusable } = withFeatures(note, withFeature("silent", () => undefined), withClear)["~mount"]();
  expectTypeOf(reusable).not.toHaveProperty("silent");
  expectTypeOf(reusable.clear).toEqualTypeOf<() => void>();
});

it("keeps a feature that may have an API", () => {
  // oxlint-disable-next-line typescript/no-explicit-any
  const loose = withFeature(note, "loose", (): any => 0)["~mount"]().form;
  expectTypeOf(loose.loose).toBeAny();
  const maybe = withFeature(note, "maybe", (): (() => void) | undefined => undefined)["~mount"]().form;
  expectTypeOf(maybe.maybe).toEqualTypeOf<(() => void) | undefined>();
  const unsure = withFeature(note, "unsure", (): unknown => 0)["~mount"]().form;
  expectTypeOf(unsure.unsure).toBeUnknown();
});
