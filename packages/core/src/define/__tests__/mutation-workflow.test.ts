import { describe, expect, it } from "vitest";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import type { PlatformAbortSignal } from "../../value.js";
import { mountProject, type Project, type SaveProject, type SaveRequest, type SaveResponse } from "../fixtures/project-mutation.js";

declare function setTimeout(run: () => void, ms: number): unknown;

const nextTurn = () => new Promise<void>((done) => setTimeout(done, 0));

interface Call {
  readonly request: SaveRequest;
  readonly signal: PlatformAbortSignal;
  readonly respond: (response: SaveResponse) => void;
  readonly fail: (error: unknown) => void;
}

const taken = { message: "Taken" };
const offline = new Error("Offline");
const draft = { action: "draft", notify: false } as const;

/** One form with its own server and cache. A request waits until the test answers it. */
function setup(id: string, { notify = false, engine }: { notify?: boolean; engine?: SubmissionEngine } = {}) {
  const calls: Call[] = [];
  const saved: Project[] = [];
  const save: SaveProject = (request, { signal }) =>
    new Promise((respond, fail) => {
      calls.push({ request, signal, respond, fail });
    });
  const project: Project = { id, name: `Project ${id}`, slug: `project-${id}` };
  const { form, dispose } = mountProject({ project, notify, save, onSaved: (next) => saved.push(next) }, engine);
  const call = (index: number) => {
    const found = calls[index];
    if (!found) throw new Error(`Request ${index} hasn't started`);
    return found;
  };
  return { form, dispose, project, calls, call, saved };
}

describe("two forms from one definition", () => {
  it("send their own values and arguments to their own server", async () => {
    const a = setup("a");
    const b = setup("b", { notify: true });
    a.form.field("name").setValue("Atlas");
    const first = a.form.submit({ action: "publish" });
    const second = b.form.submit();
    await nextTurn();

    expect(a.calls.map(({ request }) => request)).toEqual([
      { id: "a", name: "Atlas", slug: "project-a", action: "publish", notify: false },
    ]);
    expect(b.calls.map(({ request }) => request)).toEqual([{ ...b.project, action: "draft", notify: true }]);
    expect(a.call(0).signal).not.toBe(b.call(0).signal);

    b.call(0).respond({ status: "saved", project: b.project });
    const secondSettled = { status: "succeeded", intent: { action: "draft", notify: true }, result: b.project };
    expect(await second).toEqual(secondSettled);
    expect(b.form.status.get()).toEqual(secondSettled);
    expect(b.saved).toEqual([b.project]);
    expect(a.form.status.get()).toEqual({ status: "submitting", intent: { action: "publish", notify: false } });
    expect(a.saved).toEqual([]);

    const atlas = { ...a.project, name: "Atlas" };
    a.call(0).respond({ status: "saved", project: atlas });
    expect(await first).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: atlas });
    expect(a.saved).toEqual([atlas]);
    expect(b.saved).toEqual([b.project]);
    expect(b.form.get().values).toEqual({ name: "Project b", slug: "project-b" });
  });

  it("settle as invalid without a request, and save after a correction", async () => {
    const a = setup("a");
    const b = setup("b");
    a.form.field("name").setValue(" ");

    expect(await a.form.submit()).toEqual({ status: "invalid", reason: "validation", intent: draft });
    expect(a.calls).toEqual([]);
    expect(a.form.field("name").get().errors).toEqual([{ message: "Required", path: ["name"] }]);
    expect(b.form.get().errors).toEqual({});
    expect(b.form.status.get()).toEqual({ status: "idle" });

    a.form.field("name").setValue("Atlas");
    const retry = a.form.submit();
    await nextTurn();
    a.call(0).respond({ status: "saved", project: a.project });
    expect((await retry).status).toBe("succeeded");
    expect(a.form.get().errors).toEqual({});
    expect(a.saved).toEqual([a.project]);
  });

  it("put a server's rejection on the form that sent the request", async () => {
    const a = setup("a");
    const b = setup("b");
    const first = a.form.submit({ action: "publish" });
    const second = b.form.submit();
    await nextTurn();
    a.call(0).respond({ status: "refused", errors: { slug: taken } });
    b.call(0).respond({ status: "saved", project: b.project });

    expect(await first).toEqual({ status: "rejected", intent: { action: "publish", notify: false } });
    expect(a.form.get().errors).toEqual({ slug: [taken] });
    expect(a.form.status.get().status).toBe("rejected");
    expect(a.saved).toEqual([]);
    expect((await second).status).toBe("succeeded");
    expect(b.form.get().errors).toEqual({});
  });

  it("report an operational failure apart from field errors, and can retry", async () => {
    const a = setup("a");
    const b = setup("b");
    const failing = a.form.submit();
    await nextTurn();
    a.call(0).fail(offline);

    const settled = await failing;
    expect(settled).toEqual({ status: "failed", intent: draft, error: offline });
    expect(a.form.status.get()).toBe(settled);
    expect(a.form.get().errors).toEqual({});
    expect(a.saved).toEqual([]);
    expect(b.form.status.get()).toEqual({ status: "idle" });

    const retry = a.form.submit();
    await nextTurn();
    a.call(1).respond({ status: "saved", project: a.project });
    expect((await retry).status).toBe("succeeded");
    expect(a.saved).toEqual([a.project]);
  });
});

describe("cancellation", () => {
  it("aborts only the reset form's request", async () => {
    const a = setup("a");
    const b = setup("b");
    const first = a.form.submit();
    const second = b.form.submit();
    await nextTurn();
    const { signal, fail } = a.call(0);
    expect(signal.aborted).toBe(false);
    a.form.reset();

    expect(signal.aborted).toBe(true);
    // An aborted `fetch` rejects with the signal's reason.
    fail(signal.reason);
    expect(b.call(0).signal.aborted).toBe(false);
    expect(await first).toEqual({ status: "cancelled", intent: draft });
    await nextTurn();
    expect(a.form.status.get()).toEqual({ status: "idle" });
    expect(a.form.get().errors).toEqual({});

    b.call(0).respond({ status: "saved", project: b.project });
    expect((await second).status).toBe("succeeded");
    expect(a.saved).toEqual([]);
    expect(b.saved).toEqual([b.project]);
  });

  it("drops the replaced request's answer with latestWins", async () => {
    const a = setup("a", { engine: latestWins(createSubmissionEngine) });
    const first = a.form.submit();
    await nextTurn();
    const second = a.form.submit({ action: "publish" });
    expect(await first).toEqual({ status: "cancelled", intent: draft });
    await nextTurn();
    expect(a.calls.map(({ signal }) => signal.aborted)).toEqual([true, false]);

    a.call(0).respond({ status: "refused", errors: { name: taken } });
    await nextTurn();
    expect(a.form.status.get()).toEqual({ status: "submitting", intent: { action: "publish", notify: false } });
    expect(a.form.get().errors).toEqual({});

    a.call(1).respond({ status: "saved", project: a.project });
    expect(await second).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: a.project });
    expect(a.saved).toEqual([a.project]);
  });
});

describe("disposal", () => {
  it.each<[string, (call: Call, project: Project) => void]>([
    ["success", ({ respond }, project) => respond({ status: "saved", project })],
    ["rejection", ({ respond }) => respond({ status: "refused", errors: { name: taken, slug: taken } })],
    ["failure", ({ fail }) => fail(offline)],
  ])("ignores a late %s and leaves the other form pending", async (_name, answer) => {
    const a = setup("a");
    const b = setup("b");
    const first = a.form.submit();
    const second = b.form.submit();
    await nextTurn();
    a.dispose();
    expect(a.call(0).signal.aborted).toBe(true);
    expect(await first).toEqual({ status: "cancelled", intent: draft });

    answer(a.call(0), a.project);
    await nextTurn();
    expect(a.form.status.get()).toEqual({ status: "idle" });
    expect(a.form.get().errors).toEqual({});
    expect(a.saved).toEqual([]);
    expect(b.call(0).signal.aborted).toBe(false);
    expect(b.form.status.get()).toEqual({ status: "submitting", intent: draft });

    b.call(0).respond({ status: "saved", project: b.project });
    expect((await second).status).toBe("succeeded");
    expect(b.saved).toEqual([b.project]);
  });

  it("sends nothing for a submit after dispose", async () => {
    const a = setup("a");
    a.dispose();
    expect(await a.form.submit({ notify: true })).toEqual({ status: "cancelled", intent: { action: "draft", notify: true } });
    expect(a.calls).toEqual([]);
  });
});
