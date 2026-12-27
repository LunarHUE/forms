import { describe, expectTypeOf, it } from "vitest";
import { define } from "../../define/define.js";
import { pipe } from "../../define/pipe.js";
import { mountDefinition, withPlan } from "../../fixtures/mount.js";
import { feature } from "../feature.js";
import { type History, history, type HistoryForm } from "../history.js";
import { type Journal, journal, type OriginJournal } from "../journal.js";

interface Post {
  readonly title: string;
  readonly author: { readonly name: string };
  readonly tags: readonly string[];
  readonly note?: string | undefined;
}
declare const defaultValues: Post;
const definition = define({ defaultValues, onSubmit: () => {} });

describe("history", () => {
  it("takes any mounted form and an optional limit", () => {
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), history(made))));
    expectTypeOf(form.history).toEqualTypeOf<History>();
    expectTypeOf(form.history.undo).toEqualTypeOf<(this: void) => boolean>();
    expectTypeOf(form.history.status.get().canUndo).toEqualTypeOf<boolean>();
    mountDefinition(withPlan(definition, (plan, made) => pipe(plan, journal(), history(made, 10))));
  });

  it("refuses something that isn't a form", () => {
    expectTypeOf(history).parameter(0).toEqualTypeOf<HistoryForm>();
    // @ts-expect-error It has no fields to write to.
    history({ get: () => ({ values: {} }) });
  });

  it("needs a journal with runAs before it", () => {
    // @ts-expect-error The journal is missing.
    mountDefinition(withPlan(definition, (plan, form) => pipe(plan, history(form))));
    // @ts-expect-error The journal comes too late.
    mountDefinition(withPlan(definition, (plan, form) => pipe(plan, history(form), journal())));
    const listenOnly = feature({ name: "journal", setup: (): Journal => ({ subscribe: () => () => {} }) });
    // @ts-expect-error This one has no runAs.
    mountDefinition(withPlan(definition, (plan, form) => pipe(plan, listenOnly(), history(form))));
    const other = feature({ name: "journal", setup: (): OriginJournal => ({ subscribe: () => () => {}, runAs: (_origin, fn) => fn() }) });
    const { form } = mountDefinition(withPlan(definition, (plan, made) => pipe(plan, other(), history(made))));
    expectTypeOf(form.history).toEqualTypeOf<History>();
  });
});
