import { describe, expect, it, vi } from "vitest";
import type { PlatformAbortSignal } from "../../value.js";
import { createSubmissionEngine, type Settlement, type SubmissionEngine } from "../engine.js";
import { latestWins } from "../latest-wins.js";
import { quietSaves } from "../quiet-saves.js";

type Intent = "auto" | "draft" | "publish";
type State = { readonly status: "submitting"; readonly intent: Intent } | Settlement<Intent, string>;

const flush = async () => {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
};

/** An engine alone, whose handler waits for the test. `value` is what each attempt reads when it starts. */
function setup(engine: SubmissionEngine = createSubmissionEngine) {
  const runs: { readonly value: string; readonly intent: Intent; readonly signal: PlatformAbortSignal; end(result: string): void; fail(error: unknown): void }[] = [];
  const shown: string[] = [];
  const quiet: string[] = [];
  const form = { value: "one" };
  const publish = vi.fn<(state: State) => void>(({ status, intent }) => { shown.push(`${status} ${intent}`); });
  const saves = quietSaves(engine, (intent: Intent) => intent === "auto", { queue: true })<string, string, Intent, never, string, void>({
    prepare: () => ({ input: form.value, output: form.value }),
    execute: (value, { intent, signal }) => new Promise((end, fail) => { runs.push({ value, intent, signal, end, fail }); }),
    publish,
    quiet: ({ status, intent }) => { quiet.push(`${status} ${intent}`); },
  });
  return { saves, runs, shown, quiet, form, publish };
}

describe("a visible submit during a quiet save", () => {
  it("is shown at once and runs after the save, with its own intent and the newest values", async () => {
    const { saves, runs, shown, quiet, form } = setup();
    const auto = saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    expect(publish).not.toBe(auto);
    expect(shown).toEqual(["submitting publish"]);
    form.value = "two";
    await flush();
    expect(runs).toHaveLength(1);

    runs[0]?.end("saved");
    expect(await auto).toEqual({ status: "succeeded", intent: "auto", result: "saved" });
    await flush();
    expect(runs.map(({ value, intent }) => [value, intent])).toEqual([["one", "auto"], ["two", "publish"]]);
    runs[1]?.end("published");
    expect(await publish).toEqual({ status: "succeeded", intent: "publish", result: "published" });
    expect(quiet).toEqual(["succeeded auto"]);
    expect(shown).toEqual(["submitting publish", "succeeded publish"]);
  });

  it("runs even when the save fails", async () => {
    const { saves, runs, shown } = setup();
    void saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    runs[0]?.fail(new Error("offline"));
    await flush();
    runs[1]?.end("published");
    expect((await publish).status).toBe("succeeded");
    expect(shown).toEqual(["submitting publish", "succeeded publish"]);
  });

  it("is joined by later ones, before and after it starts", async () => {
    const { saves, runs } = setup();
    void saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    expect(saves.submit("draft")).toBe(publish);
    runs[0]?.end("saved");
    await flush();
    const joined = saves.submit("draft");
    runs[1]?.end("published");
    expect(await joined).toEqual(await publish);
    expect(runs).toHaveLength(2);
  });

  it("is dropped with the save by a cancel", async () => {
    const { saves, runs, shown } = setup();
    const auto = saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    saves.cancel();
    expect(await publish).toEqual({ status: "cancelled", intent: "publish" });
    expect((await auto).status).toBe("cancelled");
    expect(runs[0]?.signal.aborted).toBe(true);
    await flush();
    expect(runs).toHaveLength(1);
    expect(shown).toEqual(["submitting publish", "cancelled publish"]);

    const next = saves.submit("draft");
    await flush();
    runs[1]?.end("saved");
    expect(await next).toEqual({ status: "succeeded", intent: "draft", result: "saved" });
  });

  it("settles as cancelled when the engine refuses to start it", async () => {
    let open = true;
    let stop: (() => void) | undefined;
    const gated: SubmissionEngine = (hooks) => {
      const inner = createSubmissionEngine(hooks);
      const cancel = () => { inner.cancel(); };
      stop = cancel;
      return { submit: (intent) => (open ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })), cancel };
    };
    const { saves, runs, shown } = setup(gated);
    void saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    open = false;
    stop?.();
    expect(await publish).toEqual({ status: "cancelled", intent: "publish" });
    expect(runs).toHaveLength(1);
    expect(shown).toEqual(["submitting publish", "cancelled publish"]);
  });

  it("fails with what a listener throws as it is shown, as in the engine", async () => {
    const { saves, runs, publish } = setup();
    void saves.submit("auto");
    await flush();
    const error = new Error("observer");
    publish.mockImplementationOnce(() => { throw error; });
    expect(await saves.submit("publish")).toEqual({ status: "failed", intent: "publish", error });
    runs[0]?.end("saved");
    await flush();
    expect(runs).toHaveLength(1);
  });

  it("replaces the save when the engine does", async () => {
    const { saves, runs, shown, quiet } = setup(latestWins(createSubmissionEngine));
    void saves.submit("auto");
    await flush();
    const publish = saves.submit("publish");
    await flush();
    expect(runs.map(({ intent }) => intent)).toEqual(["auto", "publish"]);
    expect(runs[0]?.signal.aborted).toBe(true);
    runs[1]?.end("published");
    expect((await publish).status).toBe("succeeded");
    expect(quiet).toEqual(["cancelled auto"]);
    expect(shown).toEqual(["submitting publish", "succeeded publish"]);
  });
});
