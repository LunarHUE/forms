import { expect, it } from "vitest";
import { createSubmissionEngine } from "./engine.js";

it("keeps the raw snapshot for placement while submitting transformed output", async () => {
  const placed: [string, number][] = [];
  const engine = createSubmissionEngine<string, number, string, number, boolean>({
    publish() {},
    prepare: () => ({ input: "007", output: 7 }),
    execute(value, ctx) {
      expect(value).toBe(7);
      expect(ctx.intent).toBe("save");
      ctx.reject(409);
      return false;
    },
    place: (input, error) => { placed.push([input, error]); },
  });
  const pending = engine.submit("save");
  expect(engine.submit("publish")).toBe(pending);
  expect(await pending).toEqual({ status: "rejected", intent: "save" });
  expect(placed).toEqual([["007", 409]]);
});

it("settles cancellation even when validation never resolves and permits immediate retry", async () => {
  let called = 0;
  let signalOfFirst: { readonly aborted: boolean } | undefined;
  const engine = createSubmissionEngine<string, string, number, never, string>({
    publish() {},
    prepare(signal, intent) {
      if (intent === 2) return { input: "new", output: "new" };
      signalOfFirst = signal;
      return new Promise<undefined>(() => {});
    },
    execute(value) { called++; return value; },
  });
  const pending = engine.submit(1);
  engine.cancel();
  const retry = engine.submit(2);
  expect(signalOfFirst?.aborted).toBe(true);
  expect(await pending).toEqual({ status: "cancelled", intent: 1 });
  expect(await retry).toEqual({ status: "succeeded", intent: 2, result: "new" });
  expect(called).toBe(1);
});

it("ignores late rejection and failure from a cancelled request", async () => {
  const events: string[] = [];
  let finish!: () => void;
  const engine = createSubmissionEngine<number, number, string, string, number>({
    publish: ({ status }) => events.push(status),
    prepare: () => ({ input: 1, output: 1 }),
    execute: (value, ctx) => ctx.intent === "new" ? value : new Promise<number>((_, fail) => {
      finish = () => { ctx.reject("stale"); fail(new Error("late")); };
    }),
    place: () => events.push("placed"),
  });
  const first = engine.submit("old");
  await Promise.resolve();
  engine.cancel();
  const second = engine.submit("new");
  finish();
  await Promise.all([first, second]);
  expect(events).toEqual(["submitting", "cancelled", "submitting", "succeeded"]);
});

it("distinguishes validation failure from operational errors", async () => {
  const failure = new Error("unavailable");
  const engine = createSubmissionEngine({
    publish() {},
    prepare: (_, intent: boolean) => intent ? { input: 1, output: 1 } : undefined,
    execute() { throw failure; },
  });
  expect(await engine.submit(false)).toEqual({ status: "invalid", reason: "validation", intent: false });
  expect(await engine.submit(true)).toEqual({ status: "failed", error: failure, intent: true });
});

it("shares the pending promise with a submit triggered by the initial notification", async () => {
  let nested: Promise<unknown> | undefined;
  const engine = createSubmissionEngine<number, number, string, string, number, string>({
    publish(state) {
      if (state.status === "submitting") nested = engine.submit("duplicate");
    },
    prepare: () => ({ input: 1, output: 1 }),
    execute(output, ctx) {
      const report: string | undefined = ctx.reject("taken");
      expect(report).toBe("placed");
      return output;
    },
    place: () => "placed",
  });
  const first = engine.submit("first");
  expect(nested).toBe(first);
  expect(await first).toEqual({ status: "rejected", intent: "first" });
});

it("lets a submitting listener cancel before preparation", async () => {
  const events: string[] = [];
  const engine = createSubmissionEngine({
    publish(state) {
      events.push(state.status);
      if (state.status === "submitting") engine.cancel();
    },
    prepare() {
      events.push("prepare");
      return undefined;
    },
    execute() {
      events.push("execute");
    },
  });
  expect(await engine.submit("save")).toEqual({ status: "cancelled", intent: "save" });
  expect(events).toEqual(["submitting", "cancelled"]);
});

it("allows a new attempt inside the completion notification", async () => {
  let next: Promise<unknown> | undefined;
  const engine = createSubmissionEngine({
    publish(state) {
      if (state.status === "succeeded" && state.intent === 1) next = engine.submit(2);
    },
    prepare: (_, intent: number) => ({ input: intent, output: intent }),
    execute: (value) => value,
  });
  expect(await engine.submit(1)).toEqual({ status: "succeeded", intent: 1, result: 1 });
  expect(await next).toEqual({ status: "succeeded", intent: 2, result: 2 });
});
