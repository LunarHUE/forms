import { describe, expect, it, vi } from "vitest";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { defineForm } from "./definition.js";
import { mountForm } from "./headless.js";

declare function setTimeout(run: () => void, ms: number): unknown;

interface Values {
  name: string;
  tags: string[];
}
interface Props {
  readonly name: string;
}

/** Mounts a form whose saves are settled by hand, in `saves`. */
function make(props: Props = { name: "Ada" }, engine: SubmissionEngine = createSubmissionEngine) {
  const saves: { readonly values: Values; readonly props: Props; readonly done: (result: string) => void; readonly fail: (error: unknown) => void }[] = [];
  const definition = defineForm(({ name }: Props) => ({
    defaultValues: { name, tags: ["a"] },
    onSubmit: (values, ctx) =>
      new Promise<string>((done, fail) => {
        saves.push({ values, props: ctx.props, done, fail });
      }),
  }));
  const { form, dispose } = mountForm({ definition, engine }, props);
  const statuses: string[] = [];
  form.status.subscribe(({ status }) => void statuses.push(status));
  return { form, dispose, saves, statuses, name: form.field("name") };
}

/** Lets a submission reach `onSubmit`, or a late result reach the engine. */
const settle = () => new Promise<void>((done) => { setTimeout(done, 0); });

const stop = () => {
  throw new Error("stop");
};

describe("a form", () => {
  it("reads, edits and submits", async () => {
    const { form, saves, statuses, name } = make();
    const heard = vi.fn<() => void>();
    const other = vi.fn<() => void>();
    name.subscribe(heard);
    form.field("tags").subscribe(other);
    name.setValue("Grace");
    name.setTouched();
    expect(name.get()).toEqual({ value: "Grace", dirty: true, touched: true, errors: [] });
    expect(form.field("name")).toBe(name);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();

    const attempt = form.submit();
    expect(form.submit()).toBe(attempt);
    name.setValue("Lin");
    await settle();
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ values: { name: "Grace", tags: ["a"] }, props: { name: "Ada" } });
    saves[0]?.done("saved");
    expect(await attempt).toEqual({ status: "succeeded", intent: undefined, result: "saved" });
    expect(form.status.get()).toEqual({ status: "succeeded", intent: undefined, result: "saved" });
    expect(statuses).toEqual(["submitting", "succeeded"]);
    expect(name.get().value).toBe("Lin");
  });

  it("reports a failed submit and can retry", async () => {
    const { form, saves } = make();
    const error = new Error("offline");
    const first = form.submit();
    await settle();
    saves[0]?.fail(error);
    expect(await first).toEqual({ status: "failed", intent: undefined, error });
    expect(form.status.get()).toMatchObject({ status: "failed", error });
    const second = form.submit();
    await settle();
    saves[1]?.done("saved");
    expect(await second).toMatchObject({ status: "succeeded" });
  });

  it("shares nothing with another instance", async () => {
    const definition = defineForm({ defaultValues: { name: "" }, onSubmit: (values) => values.name });
    const mountOne = () => mountForm({ definition, engine: createSubmissionEngine });
    const [first, second] = [mountOne(), mountOne()];
    first.form.field("name").setValue("Ada");
    await first.form.submit();
    first.dispose();
    expect(second.form.get().values).toEqual({ name: "" });
    expect(second.form.status.get()).toEqual({ status: "idle" });
    expect(await second.form.submit()).toMatchObject({ status: "succeeded", result: "" });
  });

  it("uses the engine it is given", async () => {
    const cancel = vi.fn<() => void>();
    const engine: SubmissionEngine = (hooks) => ({
      submit(intent) {
        hooks.publish({ status: "submitting", intent });
        return Promise.resolve({ status: "rejected", intent });
      },
      cancel,
    });
    const { form, statuses } = make(undefined, engine);
    expect(await form.submit()).toEqual({ status: "rejected", intent: undefined });
    form.reset();
    expect(cancel).toHaveBeenCalledOnce();
    expect(statuses).toEqual(["submitting", "idle"]);
  });
});

describe("run", () => {
  it("commits several writes once, and none when it throws", () => {
    const { form, name } = make();
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    form.run(() => {
      name.setValue("Grace");
      form.field("tags").setValue([]);
    });
    expect(heard).toHaveBeenCalledOnce();
    const before = form.get();
    expect(() => form.run(() => {
      name.setValue("lost");
      stop();
    })).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("refuses submit and reset inside it, but not in a listener of its commit", async () => {
    const { form, saves, name } = make();
    expect(() => form.run(() => void form.submit())).toThrow("Call submit() after run()");
    expect(() => form.run(() => form.run(() => form.reset()))).toThrow("Call reset() after run()");
    const unsubscribe = form.subscribe(() => void form.submit());
    form.run(() => name.setValue("Grace"));
    unsubscribe();
    await settle();
    expect(saves.map(({ values }) => values.name)).toEqual(["Grace"]);
    form.reset();
    expect(name.get().value).toBe("Ada");
  });
});

describe("reset", () => {
  it("cancels the pending submit and ignores its late result", async () => {
    const { form, saves, statuses, name } = make();
    name.setValue("Grace");
    const lost = form.submit();
    await settle();
    form.reset({ values: { name: "Lin", tags: [] } });
    expect(await lost).toEqual({ status: "cancelled", intent: undefined });
    expect(name.get()).toEqual({ value: "Lin", dirty: false, touched: false, errors: [] });

    const kept = form.submit();
    await settle();
    saves[0]?.done("late");
    await settle();
    expect(form.status.get().status).toBe("submitting");
    saves[1]?.done("saved");
    expect(await kept).toMatchObject({ status: "succeeded", result: "saved" });
    expect(saves[1]?.values.name).toBe("Lin");
    expect(statuses).toEqual(["submitting", "idle", "submitting", "succeeded"]);
    form.reset({ to: "initial" });
    expect(name.get().value).toBe("Ada");
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("ignores a late failure", async () => {
    const { form, saves } = make();
    void form.submit();
    await settle();
    form.reset();
    saves[0]?.fail(new Error("late"));
    await settle();
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("cancels before onSubmit when a listener resets on submitting", async () => {
    const { form, saves, name } = make();
    name.setValue("Grace");
    const unsubscribe = form.status.subscribe(({ status }) => {
      if (status === "submitting") form.reset();
    });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    unsubscribe();
    await settle();
    expect(saves).toEqual([]);
    expect(name.get().value).toBe("Ada");
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it.each(["state", "status"] as const)("lets a %s listener submit the reset values", async (source) => {
    const { form, saves, name } = make();
    name.setValue("Grace");
    const lost = form.submit();
    await settle();
    const seen: unknown[] = [];
    let next: Promise<unknown> | undefined;
    const resubmit = () => {
      unsubscribe();
      seen.push(form.get().values.name, form.status.get().status);
      next = form.submit();
    };
    const unsubscribe = (source === "state" ? form : form.status).subscribe(resubmit);
    form.reset();
    expect(seen).toEqual(["Ada", "idle"]);
    expect(form.status.get().status).toBe("submitting");
    expect(await lost).toMatchObject({ status: "cancelled" });
    await settle();
    expect(saves.map(({ values }) => values.name)).toEqual(["Grace", "Ada"]);
    saves[1]?.done("saved");
    expect(await next).toMatchObject({ status: "succeeded" });
  });

  it("lets an engine's abort listener submit the reset values", async () => {
    let resubmit: (() => void) | undefined;
    const engine: SubmissionEngine = (hooks) => {
      const inner = createSubmissionEngine(hooks);
      return {
        submit: (intent) => inner.submit(intent),
        cancel() {
          inner.cancel();
          // What a listener on the aborted signal can do.
          const once = resubmit;
          resubmit = undefined;
          once?.();
        },
      };
    };
    const { form, saves, name } = make(undefined, engine);
    name.setValue("Grace");
    void form.submit();
    await settle();
    resubmit = () => void form.submit();
    form.reset();
    expect(form.status.get().status).toBe("submitting");
    await settle();
    expect(saves.map(({ values }) => values.name)).toEqual(["Grace", "Ada"]);
  });

  it.each(["state", "status"] as const)("finishes when a %s listener throws", async (source) => {
    const { form, name } = make();
    name.setValue("Grace");
    const lost = form.submit();
    if (source === "state") form.subscribe(stop);
    else form.status.subscribe(stop);
    const heard = vi.fn<(status: { readonly status: string }) => void>();
    form.status.subscribe(heard);
    expect(() => form.reset()).toThrow("stop");
    expect(name.get().value).toBe("Ada");
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(heard).toHaveBeenCalledOnce();
    expect(await lost).toMatchObject({ status: "cancelled" });
  });
});

describe("dispose", () => {
  it("cancels the pending submit and refuses later ones", async () => {
    const { form, dispose, saves, statuses, name } = make();
    name.setValue("Grace");
    const lost = form.submit();
    await settle();
    let retry: Promise<unknown> | undefined;
    form.status.subscribe(() => { retry = form.submit(); });
    dispose();
    dispose();
    saves[0]?.done("late");
    expect(await lost).toMatchObject({ status: "cancelled" });
    expect(await retry).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    await settle();
    expect(saves).toHaveLength(1);
    expect(statuses).toEqual(["submitting", "idle"]);
    expect(name.get().value).toBe("Grace");
  });
});
