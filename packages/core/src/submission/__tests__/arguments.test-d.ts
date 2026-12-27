import { expectTypeOf, it } from "vitest";
import { submissionArguments } from "../arguments.js";
import { createSubmissionEngine, type Settlement } from "../engine.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

it("takes partial overrides when there are defaults", () => {
  const resolve = submissionArguments<SaveArguments>({ action: "draft", notify: false });
  expectTypeOf(resolve).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments> | undefined]>();
  expectTypeOf(resolve).returns.toEqualTypeOf<SaveArguments>();
  resolve();
  resolve({ action: "publish" });

  // @ts-expect-error The action is one of two literals.
  resolve({ action: "delete" });
  // @ts-expect-error The arguments have no such key.
  resolve({ publish: true });
  // @ts-expect-error A required argument can't be replaced with undefined.
  resolve({ action: undefined });
  // @ts-expect-error `notify` has no default.
  submissionArguments<SaveArguments>({ action: "draft" });
  // @ts-expect-error The default isn't one of the actions.
  submissionArguments<SaveArguments>({ action: "delete", notify: false });
});

it("requires every argument when there are no defaults", () => {
  const resolve = submissionArguments<SaveArguments>();
  expectTypeOf(resolve).parameters.toEqualTypeOf<[args: SaveArguments]>();
  resolve({ action: "publish", notify: true });

  // @ts-expect-error The arguments are missing.
  resolve();
  // @ts-expect-error `notify` is missing.
  resolve({ action: "publish" });
});

it("infers the arguments from typed defaults", () => {
  const defaults: SaveArguments = { action: "draft", notify: false };
  expectTypeOf(submissionArguments(defaults)).toEqualTypeOf<(overrides?: Partial<SaveArguments>) => SaveArguments>();
});

it("refuses defaults for a union of object types", () => {
  type Command = { action: "draft" } | { action: "schedule"; at: string };
  // @ts-expect-error `{ action: "schedule" }` over these defaults would have no `at`.
  submissionArguments<Command>({ action: "draft" });

  const resolve = submissionArguments<Command>();
  expectTypeOf(resolve).returns.toEqualTypeOf<Command>();
  resolve({ action: "schedule", at: "09:00" });
  // @ts-expect-error `at` is missing.
  resolve({ action: "schedule" });
});

it("keeps the literals through the engine's intent", () => {
  const engine = createSubmissionEngine({
    publish() {},
    prepare: (_, intent: SaveArguments) => ({ input: "title", output: intent.action }),
    execute: (action, { intent }) => {
      expectTypeOf(intent).toEqualTypeOf<SaveArguments>();
      return action;
    },
  });
  const resolve = submissionArguments<SaveArguments>({ action: "draft", notify: false });
  expectTypeOf(engine.submit(resolve())).toEqualTypeOf<Promise<Settlement<SaveArguments, "draft" | "publish">>>();
});

it("leaves a form without arguments alone", () => {
  const engine = createSubmissionEngine({
    publish() {},
    prepare: (_signal, _intent: undefined) => ({ input: 1, output: 1 }),
    execute: (value) => value,
  });
  expectTypeOf(engine.submit(undefined)).toEqualTypeOf<Promise<Settlement<undefined, number>>>();
  // @ts-expect-error This form takes no arguments.
  void engine.submit({ action: "draft" });
});
