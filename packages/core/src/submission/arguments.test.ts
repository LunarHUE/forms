import { describe, expect, it } from "vitest";
import { submissionArguments } from "./arguments.js";
import { createSubmissionEngine, type Settlement } from "./engine.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

interface InstanceProps {
  readonly id: string;
  readonly defaults: SaveArguments;
}

type Status = { readonly status: "submitting"; readonly intent: SaveArguments } | Settlement<SaveArguments, string>;

/** One form instance. Its handler waits for `finish`, so a test can act while it is pending. */
function createForm({ id, defaults }: InstanceProps) {
  const statuses: Status[] = [];
  const saved: { readonly id: string; readonly args: SaveArguments }[] = [];
  let finish!: () => void;
  const engine = createSubmissionEngine<string, string, SaveArguments, never, string>({
    publish: (status) => { statuses.push(status); },
    prepare: () => ({ input: "title", output: "title" }),
    execute: (_, { intent }) => {
      saved.push({ id, args: intent });
      return new Promise((done) => { finish = () => done(`${id}:${intent.action}`); });
    },
  });
  const resolve = submissionArguments<SaveArguments>(defaults);
  return {
    statuses,
    saved,
    submit: (overrides?: Partial<SaveArguments>) => engine.submit(resolve(overrides)),
    reset: () => { engine.cancel(); },
    finish: () => { finish(); },
  };
}

const draft: SaveArguments = { action: "draft", notify: false };

describe("the resolver", () => {
  it("returns the defaults, or the overrides on top of them", () => {
    const resolve = submissionArguments<SaveArguments>(draft);
    expect(resolve()).toEqual({ action: "draft", notify: false });
    expect(resolve({})).toEqual({ action: "draft", notify: false });
    expect(resolve({ action: "publish" })).toEqual({ action: "publish", notify: false });
    expect(resolve({ notify: true })).toEqual({ action: "draft", notify: true });
    expect(resolve()).toEqual({ action: "draft", notify: false });
  });

  it("copies the complete arguments when there are no defaults", () => {
    const resolve = submissionArguments<SaveArguments>();
    const args: SaveArguments = { action: "publish", notify: true };
    const resolved = resolve(args);
    args.action = "draft";
    expect(resolved).toEqual({ action: "publish", notify: true });
  });

  it("keeps the defaults when their source or a result changes", () => {
    const source: SaveArguments = { ...draft };
    const resolve = submissionArguments(source);
    source.action = "publish";
    resolve().notify = true;
    expect(resolve()).toEqual({ action: "draft", notify: false });
  });

  it("lets an explicit undefined replace a default that allows it", () => {
    const resolve = submissionArguments<{ note: string | undefined }>({ note: "autosave" });
    expect(resolve({ note: undefined })).toEqual({ note: undefined });
  });
});

describe("with the submission engine", () => {
  it("gives the handler, the status and the settlement one set of arguments", async () => {
    const form = createForm({ id: "a", defaults: draft });
    const pending = form.submit({ action: "publish" });
    await Promise.resolve();
    form.finish();
    const intent = { action: "publish", notify: false };
    expect(await pending).toEqual({ status: "succeeded", intent, result: "a:publish" });
    expect(form.statuses).toEqual([
      { status: "submitting", intent },
      { status: "succeeded", intent, result: "a:publish" },
    ]);
    expect(form.saved).toEqual([{ id: "a", args: intent }]);
  });

  it("keeps the first call's arguments when another call joins it", async () => {
    const form = createForm({ id: "a", defaults: draft });
    const first = form.submit();
    const second = form.submit({ action: "publish" });
    expect(second).toBe(first);
    await Promise.resolve();
    form.finish();
    expect(await second).toEqual({ status: "succeeded", intent: draft, result: "a:draft" });
    expect(form.saved).toHaveLength(1);
  });

  it("goes back to the defaults after a reset", async () => {
    const form = createForm({ id: "a", defaults: draft });
    const first = form.submit({ action: "publish", notify: true });
    await Promise.resolve();
    form.reset();
    const second = form.submit();
    expect(second).not.toBe(first);
    expect(await first).toEqual({ status: "cancelled", intent: { action: "publish", notify: true } });
    form.finish();
    expect(await second).toEqual({ status: "succeeded", intent: draft, result: "a:draft" });
  });

  it("keeps instances apart, and their props out of the arguments", async () => {
    const a = createForm({ id: "a", defaults: draft });
    const b = createForm({ id: "b", defaults: { action: "publish", notify: true } });
    const pendingA = a.submit({ notify: true });
    const pendingB = b.submit();
    await Promise.resolve();
    a.reset();
    b.finish();
    expect(await pendingA).toEqual({ status: "cancelled", intent: { action: "draft", notify: true } });
    expect(await pendingB).toEqual({ status: "succeeded", intent: { action: "publish", notify: true }, result: "b:publish" });
    expect(a.saved).toEqual([{ id: "a", args: { action: "draft", notify: true } }]);
    expect(b.saved).toEqual([{ id: "b", args: { action: "publish", notify: true } }]);
  });

  it("passes arguments without defaults straight through", async () => {
    const resolve = submissionArguments<SaveArguments>();
    const engine = createSubmissionEngine({
      publish() {},
      prepare: (_, intent: SaveArguments) => ({ input: intent, output: intent.action }),
      execute: (action) => action,
    });
    const intent: SaveArguments = { action: "publish", notify: true };
    expect(await engine.submit(resolve(intent))).toEqual({ status: "succeeded", intent, result: "publish" });
  });
});
