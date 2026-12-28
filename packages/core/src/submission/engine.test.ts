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

declare function setTimeout(run: () => void, ms: number): unknown;

// Vitest fails the run on an unhandled rejection. Node reports one after microtasks drain, so wait a turn.
const nextTurn = () => new Promise<void>((done) => setTimeout(done, 0));

it("settles once with the first error when submitting and failed observers both throw", async () => {
  const events: string[] = [];
  let broken = true;
  const engine = createSubmissionEngine({
    publish({ status }) {
      events.push(status);
      if (broken) throw new Error(status);
    },
    prepare(_, intent: number) {
      events.push("prepare");
      return { input: intent, output: intent };
    },
    execute: (value) => value,
  });
  const first = engine.submit(1);
  expect(await first).toEqual({ status: "failed", intent: 1, error: new Error("submitting") });
  await nextTurn();
  expect(events).toEqual(["submitting", "failed"]);

  broken = false;
  const second = engine.submit(2);
  expect(second).not.toBe(first);
  expect(await second).toEqual({ status: "succeeded", intent: 2, result: 2 });
});

it.each(["prepare", "execute"])("keeps a %s failure when the failed observer throws", async (stage) => {
  const failure = new Error("unavailable");
  const fail = () => { throw failure; };
  const engine = createSubmissionEngine<number, number, string, never, number>({
    publish({ status }) {
      if (status === "failed") throw new Error("observer");
    },
    prepare: () => stage === "prepare" ? fail() : { input: 1, output: 1 },
    execute: async () => fail(),
  });
  const settlement = await engine.submit("save");
  await nextTurn();
  expect(settlement).toEqual({ status: "failed", intent: "save", error: failure });
  expect(settlement.status === "failed" && settlement.error).toBe(failure);
});

it.each(["succeeded", "invalid", "rejected"])("keeps a %s settlement when its observer throws", async (outcome) => {
  const events: string[] = [];
  const engine = createSubmissionEngine<number, number, string, string, number>({
    publish({ status }) {
      events.push(status);
      if (status === outcome) throw new Error("observer");
    },
    prepare: () => outcome === "invalid" ? undefined : { input: 1, output: 1 },
    execute(value, ctx) {
      if (outcome === "rejected") ctx.reject();
      return value;
    },
  });
  expect((await engine.submit("save")).status).toBe(outcome);
  await nextTurn();
  expect(events).toEqual(["submitting", outcome]);
});

it("keeps an attempt started by a failed observer that then throws", async () => {
  let next: Promise<unknown> | undefined;
  const failure = new Error("unavailable");
  const engine = createSubmissionEngine({
    publish(state) {
      if (state.status !== "failed") return;
      next = engine.submit(2);
      throw new Error("observer");
    },
    prepare: (_, intent: number) => ({ input: intent, output: intent }),
    execute(value) {
      if (value === 1) throw failure;
      return value;
    },
  });
  expect(await engine.submit(1)).toEqual({ status: "failed", intent: 1, error: failure });
  expect(await next).toEqual({ status: "succeeded", intent: 2, result: 2 });
  await nextTurn();
});

it("aborts and settles before cancel throws its observer's error", async () => {
  const failure = new Error("observer");
  let signal: { readonly aborted: boolean } | undefined;
  const engine = createSubmissionEngine({
    publish({ status }) {
      if (status === "cancelled") throw failure;
    },
    prepare(given, intent: number) {
      if (intent === 2) return { input: 2, output: 2 };
      signal = given;
      return new Promise<undefined>(() => {});
    },
    execute: (value: number) => value,
  });
  const pending = engine.submit(1);
  expect(() => engine.cancel()).toThrow(failure);
  expect(signal?.aborted).toBe(true);
  expect(await pending).toEqual({ status: "cancelled", intent: 1 });
  expect(await engine.submit(2)).toEqual({ status: "succeeded", intent: 2, result: 2 });
});
