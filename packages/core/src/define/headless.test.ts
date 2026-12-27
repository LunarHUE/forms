import { describe, expect, it, vi } from "vitest";
import { field, validate } from "../fields/field.js";
import { mountDefinition } from "../fixtures/mount.js";
import { setIssues } from "../internal/issues.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { validateFields } from "../validation/run.js";
import type { PlatformAbortSignal } from "../value.js";
import { define } from "./define.js";
import { defineForm, type Definition } from "./definition.js";
import { mountForm, type MountFormOptions, type MountTransformOptions } from "./headless.js";
import { withEngine } from "./with-engine.js";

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
  const definition = withEngine(engine)(({ name }: Props) => ({
    defaultValues: { name, tags: ["a"] },
    onSubmit: (values, ctx) =>
      new Promise<string>((done, fail) => {
        saves.push({ values, props: ctx.props, done, fail });
      }),
  }));
  const { form, dispose } = mountDefinition(definition, props);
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
    const definition = define({ defaultValues: { name: "" }, onSubmit: (values) => values.name });
    const mountOne = () => mountDefinition(definition);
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

  it("leaves the pending submission alone when the state can't be reset", async () => {
    const signals: PlatformAbortSignal[] = [];
    let done!: (result: string) => void;
    const definition = defineForm(() => ({
      defaultValues: { name: "Ada" },
      onSubmit: () => new Promise<string>((resolve) => { done = resolve; }),
    }));
    const { form } = mountForm({
      definition,
      engine: createSubmissionEngine,
      validate: (_form, { signal }) => {
        signals.push(signal);
        return true;
      },
    });
    form.field("name").setValue("Grace");
    const attempt = form.submit();
    await settle();
    const before = form.get();
    const [heard, statuses] = [vi.fn<() => void>(), vi.fn<() => void>()];
    form.subscribe(heard);
    form.status.subscribe(statuses);

    expect(() => {
      form.reset({
        get values(): { name: string } {
          throw new Error("no values");
        },
      });
    }).toThrow("no values");
    expect(form.get()).toBe(before);
    expect(form.status.get()).toEqual({ status: "submitting", intent: undefined });
    expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
    expect(form.submit()).toBe(attempt);
    expect(heard).not.toHaveBeenCalled();
    expect(statuses).not.toHaveBeenCalled();

    done("saved");
    const saved = { status: "succeeded", intent: undefined, result: "saved" };
    expect(await attempt).toEqual(saved);
    expect(form.status.get()).toEqual(saved);
    expect(statuses).toHaveBeenCalledTimes(1);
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

/** Mounts a form whose handler gets the attempt's signal and the form itself. */
function mountWith(run: (signal: PlatformAbortSignal, mounted: { readonly reset: () => void; readonly dispose: () => void }) => unknown, engine: SubmissionEngine = createSubmissionEngine) {
  const signals: PlatformAbortSignal[] = [];
  const checked: PlatformAbortSignal[] = [];
  const definition = defineForm(() => ({
    defaultValues: { name: "Ada" },
    onSubmit: (_values, { signal }) => {
      signals.push(signal);
      return run(signal, { reset: () => { form.reset(); }, dispose: () => { dispose(); } });
    },
  }));
  const { form, dispose } = mountForm({
    definition,
    engine,
    validate: (_form, { signal }) => {
      checked.push(signal);
      return true;
    },
  });
  return { form, dispose, signals, checked };
}
const forever = () => new Promise<void>(() => {});

/** Cancels the pending attempt on every submit, as an engine with another policy may. */
const replacing: SubmissionEngine = (hooks) => {
  const inner = createSubmissionEngine(hooks);
  return {
    submit(intent) {
      inner.cancel();
      return inner.submit(intent);
    },
    cancel: () => { inner.cancel(); },
  };
};

describe("onSubmit's signal", () => {
  it("aborts on reset, and the next attempt gets a fresh one", async () => {
    const { form, signals, checked } = mountWith(forever);
    const lost = form.submit();
    await settle();
    expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
    form.reset();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect(await lost).toMatchObject({ status: "cancelled" });

    void form.submit();
    await settle();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    expect(signals[1]).not.toBe(signals[0]);
    expect(signals[0]).toBe(checked[0]);
    expect(signals[1]).toBe(checked[1]);
  });

  it("aborts on dispose, in that form only", async () => {
    const [first, second] = [mountWith(forever), mountWith(forever)];
    const lost = first.form.submit();
    void second.form.submit();
    await settle();
    first.dispose();
    expect(await lost).toMatchObject({ status: "cancelled" });
    expect(first.signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect(second.signals.map(({ aborted }) => aborted)).toEqual([false]);
  });

  it("lets a handler stop between steps, and still settles as cancelled", async () => {
    const steps: string[] = [];
    let resume!: () => void;
    const { form } = mountWith(async (signal) => {
      steps.push("upload");
      await new Promise<void>((done) => { resume = done; });
      signal.throwIfAborted();
      steps.push("save");
    });
    const lost = form.submit();
    await settle();
    form.reset();
    resume();
    await settle();
    expect(await lost).toEqual({ status: "cancelled", intent: undefined });
    expect(steps).toEqual(["upload"]);
    expect(form.status.get()).toEqual({ status: "idle" });

    const kept = form.submit();
    await settle();
    resume();
    expect(await kept).toMatchObject({ status: "succeeded" });
    expect(steps).toEqual(["upload", "upload", "save"]);
  });

  it.each(["reset", "dispose"] as const)("aborts at once when a synchronous handler calls %s", async (how) => {
    const seen: boolean[] = [];
    const { form } = mountWith((signal, mounted) => {
      seen.push(signal.aborted);
      mounted[how]();
      seen.push(signal.aborted);
      return "ignored";
    });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(seen).toEqual([false, true]);
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("stays unaborted once the attempt has settled", async () => {
    let fail = false;
    const { form, dispose, signals } = mountWith(() => {
      if (fail) throw new Error("offline");
      return "saved";
    });
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "saved" });
    fail = true;
    expect(await form.submit()).toMatchObject({ status: "failed" });
    form.reset();
    dispose();
    expect(signals.map(({ aborted }) => aborted)).toEqual([false, false]);
  });

  it("aborts when an engine cancels the pending attempt for a new one", async () => {
    const { form, signals } = mountWith(forever, replacing);
    const lost = form.submit();
    await settle();
    void form.submit();
    await settle();
    expect(await lost).toMatchObject({ status: "cancelled" });
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  });
});

interface Contact {
  name: string;
  email: string;
}
const error = (message: string) => ({ message });
const required = (value: string) => (value ? undefined : error("Required"));
const nameField = field("", validate(required));
const checkName: MountFormOptions<Contact, undefined, string>["validate"] = (form) => validateFields(form, { name: nameField });

/** Mounts a form with two empty fields that saves at once. */
function mountContact(check: MountFormOptions<Contact, undefined, string>["validate"]) {
  const onSubmit = vi.fn<(values: Contact, ctx: { readonly input: Contact }) => string>(() => "saved");
  const { form, dispose } = mountForm({
    definition: defineForm({ defaultValues: { name: "", email: "" }, onSubmit: (values: Contact, ctx) => onSubmit(values, ctx) }),
    engine: createSubmissionEngine,
    validate: check,
  });
  const statuses: string[] = [];
  form.status.subscribe(({ status }) => void statuses.push(status));
  return { form, dispose, onSubmit, statuses, name: form.field("name") };
}

describe("validate", () => {
  it("settles as invalid without calling onSubmit, then submits once the values pass", async () => {
    const fields = { name: nameField, email: field("", validate(required)) };
    const { form, onSubmit, statuses, name } = mountContact((state) => validateFields(state, fields));
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    const invalid = { status: "invalid", reason: "validation", intent: undefined };
    expect(await form.submit()).toEqual(invalid);
    expect(form.status.get()).toEqual(invalid);
    expect(name.get().errors).toEqual([error("Required")]);
    expect(form.get().issues).toEqual({ name: [error("Required")], email: [error("Required")] });
    expect(heard).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();

    name.setValue("Ada");
    form.field("email").setValue("a@b.c");
    const { values } = form.get();
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: "saved" });
    expect(form.get().issues).toEqual({});
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0]?.[0]).toBe(values);
    expect(onSubmit.mock.calls[0]?.[1].input).toBe(values);
    expect(statuses).toEqual(["submitting", "invalid", "submitting", "succeeded"]);
  });

  it("isn't blocked by user errors", async () => {
    const { form, name } = mountContact((state) => validateFields(state, { email: field("") }));
    name.setErrors([error("taken")]);
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(name.get().errors).toEqual([error("taken")]);
  });

  it("counts a throwing check as invalid", async () => {
    const { form, onSubmit, name } = mountContact((state) => validateFields(state, { name: field("", validate(stop)) }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(name.get().errors).toEqual([error("stop")]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("fails and keeps the state when mapError throws, and can retry", async () => {
    const failure = new Error("mapError");
    let broken = true;
    const { form, onSubmit, statuses } = mountContact((state) =>
      validateFields(state, { name: nameField, email: field("", validate(() => (broken ? stop() : undefined))) }, {
        mapError: () => {
          throw failure;
        },
      }));
    const before = form.get();
    const settled = await form.submit();
    expect(settled).toEqual({ status: "failed", intent: undefined, error: failure });
    expect(settled).toHaveProperty("error", failure);
    expect(form.get()).toBe(before);
    expect(onSubmit).not.toHaveBeenCalled();

    broken = false;
    form.field("name").setValue("Ada");
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(statuses).toEqual(["submitting", "failed", "submitting", "succeeded"]);
  });

  it("fails when a state listener throws on the new issues, which stay", async () => {
    const { form, onSubmit, name } = mountContact(checkName);
    form.subscribe(stop);
    expect(await form.submit()).toMatchObject({ status: "failed", error: new Error("stop") });
    expect(name.get().errors).toEqual([error("Required")]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("checks what a submitting listener wrote", async () => {
    const { form, onSubmit, name } = mountContact(checkName);
    form.status.subscribe(({ status }) => {
      if (status === "submitting") name.setValue("Ada");
    });
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ name: "Ada", email: "" });
  });

  it.each(["check", "listener"] as const)("submits the checked values when a %s writes during validation", async (source) => {
    const seen: string[] = [];
    const write = () => name.setValue("");
    const fields = {
      email: field("", validate(() => {
        if (source === "check") write();
        return undefined;
      })),
      name: field("", validate((value: string) => {
        seen.push(value);
        return required(value);
      })),
    };
    const { form, onSubmit, name } = mountContact((state) => validateFields(state, fields));
    // The first attempt leaves an issue, so the second one's commit has something to tell.
    await form.submit();
    name.setValue("Ada");
    if (source === "listener") {
      const unsubscribe = form.subscribe(() => {
        unsubscribe();
        write();
      });
    }
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(seen).toEqual(["", "Ada"]);
    expect(onSubmit.mock.calls).toHaveLength(1);
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ name: "Ada", email: "" });
    expect(name.get().value).toBe("");
  });

  it("joins the pending attempt when a listener submits during validation", async () => {
    const check = vi.fn<() => undefined>();
    const { form, onSubmit } = mountContact((state) => validateFields(state, { name: nameField, email: field("", validate(check)) }));
    const joined: unknown[] = [];
    form.subscribe(() => void joined.push(form.submit()));
    const attempt = form.submit();
    expect(joined).toEqual([attempt]);
    expect(joined[0]).toBe(attempt);
    expect(await attempt).toMatchObject({ status: "invalid" });
    expect(check).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each(["submit", "reset"] as const)("refuses a %s inside a check", async (method) => {
    const { form, onSubmit, name } = mountContact((state) =>
      validateFields(state, { name: field("", validate((_value: string) => void form[method]())) }));
    name.setValue("Ada");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(name.get()).toMatchObject({ value: "Ada", errors: [error(`Call ${method}() after run(), not inside it.`)] });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each(["valid", "invalid"] as const)("cancels a %s attempt when a listener resets on its issues", async (kind) => {
    const { form, onSubmit, statuses, name } = mountContact(checkName);
    await form.submit();
    if (kind === "valid") name.setValue("Ada");
    // The invalid attempt commits too, since its check returns a new error object.
    const unsubscribe = form.subscribe(() => {
      unsubscribe();
      form.reset();
    });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(name.get()).toEqual({ value: "", dirty: false, touched: false, errors: [] });
    expect(form.get().issues).toEqual({});
    expect(statuses).toEqual(["submitting", "invalid", "submitting", "idle"]);
  });

  it("resets the issues and status of an invalid submit", async () => {
    const { form, name } = mountContact(checkName);
    await form.submit();
    form.reset();
    expect(name.get().errors).toEqual([]);
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it.each(["check", "listener"] as const)("cancels when a %s disposes the form, and never validates again", async (source) => {
    const check = vi.fn<(value: string) => ReturnType<typeof required>>((value) => {
      if (source === "check") dispose();
      return required(value);
    });
    const { form, dispose, onSubmit } = mountContact((state) => validateFields(state, { name: field("", validate(check)) }));
    if (source === "listener") form.subscribe(() => dispose());
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    await settle();
    expect(check).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("keeps instances that share fields independent", async () => {
    const [first, second] = [mountContact(checkName), mountContact(checkName)];
    second.name.setValue("Ada");
    expect(await Promise.all([first.form.submit(), second.form.submit()])).toMatchObject([{ status: "invalid" }, { status: "succeeded" }]);
    expect(second.form.get().issues).toEqual({});
  });
});

interface Edited {
  age: string;
}
interface Parsed {
  age: number;
}
type Check = MountTransformOptions<Edited, Parsed, undefined, string>["validate"];
const invalid = { status: "invalid", reason: "validation", intent: undefined };

/** Mounts a form that edits a string and submits a number. */
function mountAge(validateAge: Check, engine: SubmissionEngine = createSubmissionEngine) {
  const onSubmit = vi.fn<(values: Parsed, ctx: { readonly input: Edited }) => string>(() => "saved");
  const definition: Definition<Edited, Parsed, undefined, string> = {
    resolve: () => ({ defaultValues: { age: "1" }, props: undefined, onSubmit }),
  };
  const { form, dispose } = mountForm({ definition, engine, validate: validateAge });
  const statuses: string[] = [];
  form.status.subscribe(({ status }) => void statuses.push(status));
  return { form, dispose, onSubmit, statuses, age: form.field("age") };
}

/** The headless form has no way to refuse yet, so this engine does it. */
const refusing: SubmissionEngine = (hooks) => createSubmissionEngine({ ...hooks, refused: () => true });

/** A check that answers by hand, then reports an issue and returns the answer. */
function slowCheck() {
  const calls: { readonly input: Edited; readonly signal: PlatformAbortSignal; readonly answer: (valid: boolean) => void; readonly fail: (error: unknown) => void }[] = [];
  const finished = vi.fn<() => void>();
  const check: Check = async (form, { input, signal }) => {
    const valid = await new Promise<boolean>((answer, fail) => { calls.push({ input, signal, answer, fail }); });
    form.run(() => setIssues(form, "age", valid ? [] : [error("Too young")]));
    finished();
    return valid && { input, output: { age: Number(input.age) } };
  };
  return { calls, check, finished };
}

describe("a transforming validate", () => {
  it("gives onSubmit the output and keeps the input in the form", async () => {
    const { form, onSubmit, age } = mountAge((_form, { input }) => ({ input, output: { age: Number(input.age) } }));
    age.setValue("42");
    const { values } = form.get();
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: "saved" });
    expect(onSubmit.mock.calls).toEqual([[{ age: 42 }, { input: { age: "42" }, props: undefined, signal: expect.objectContaining({ aborted: false }) }]]);
    expect(onSubmit.mock.calls[0]?.[1].input).toBe(values);
    expect(form.get().values).toBe(values);
  });

  it("submits the checked snapshot when the form is edited while it is pending", async () => {
    const { calls, check } = slowCheck();
    const { form, onSubmit, statuses, age } = mountAge(check);
    age.setValue("42");
    const attempt = form.submit();
    expect(form.submit()).toBe(attempt);
    expect(calls).toHaveLength(1);
    age.setValue("7");
    calls[0]?.answer(true);
    expect(await attempt).toMatchObject({ status: "succeeded" });
    expect(onSubmit.mock.calls).toEqual([[{ age: 42 }, { input: { age: "42" }, props: undefined, signal: expect.objectContaining({ aborted: false }) }]]);
    expect(age.get().value).toBe("7");
    expect(statuses).toEqual(["submitting", "succeeded"]);
  });

  it("settles as invalid when it resolves to false, and can retry", async () => {
    const { calls, check } = slowCheck();
    const { form, onSubmit, age } = mountAge(check);
    const first = form.submit();
    calls[0]?.answer(false);
    expect(await first).toEqual(invalid);
    expect(age.get().errors).toEqual([error("Too young")]);
    expect(onSubmit).not.toHaveBeenCalled();
    const second = form.submit();
    calls[1]?.answer(true);
    expect(await second).toMatchObject({ status: "succeeded" });
    expect(age.get().errors).toEqual([]);
  });

  it.each(["throws", "rejects"] as const)("settles as failed when it %s", async (how) => {
    const failure = new Error("offline");
    const { form, onSubmit } = mountAge(() => {
      if (how === "throws") throw failure;
      return Promise.reject(failure);
    });
    const settled = await form.submit();
    expect(settled).toEqual({ status: "failed", intent: undefined, error: failure });
    expect(settled).toHaveProperty("error", failure);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("settles as rejected only after onSubmit got the output", async () => {
    let valid = false;
    const { form, onSubmit } = mountAge(async (_form, { input }) => valid && { input, output: { age: 2 } }, refusing);
    expect(await form.submit()).toEqual(invalid);
    expect(onSubmit).not.toHaveBeenCalled();
    valid = true;
    expect(await form.submit()).toEqual({ status: "rejected", intent: undefined });
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ age: 2 });
  });

  it.each(["reset", "dispose"] as const)("cancels at once on %s and drops a late answer", async (how) => {
    const { calls, check, finished } = slowCheck();
    const { form, dispose, onSubmit, statuses } = mountAge(check);
    const lost = form.submit();
    expect(calls[0]?.signal.aborted).toBe(false);
    if (how === "reset") form.reset();
    else dispose();
    expect(calls[0]?.signal.aborted).toBe(true);
    // Settles while the check still hasn't answered.
    expect(await lost).toEqual({ status: "cancelled", intent: undefined });
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    calls[0]?.answer(false);
    await settle();
    expect(finished).toHaveBeenCalledOnce();
    expect(heard).not.toHaveBeenCalled();
    expect(form.get().issues).toEqual({});
    expect(onSubmit).not.toHaveBeenCalled();
    expect(statuses).toEqual(["submitting", "idle"]);
  });

  it("keeps a cancelled check away from the attempt after it", async () => {
    const { calls, check, finished } = slowCheck();
    const { form, onSubmit, statuses, age } = mountAge(check);
    const lost = form.submit();
    form.reset({ values: { age: "30" } });
    const kept = form.submit();
    calls[0]?.answer(false);
    expect(await lost).toMatchObject({ status: "cancelled" });
    await settle();
    expect(finished).toHaveBeenCalledOnce();
    expect(form.status.get()).toMatchObject({ status: "submitting" });
    expect(age.get().errors).toEqual([]);
    expect(calls[1]?.signal.aborted).toBe(false);
    calls[1]?.answer(true);
    expect(await kept).toMatchObject({ status: "succeeded" });
    expect(onSubmit.mock.calls.map(([values]) => values)).toEqual([{ age: 30 }]);
    expect(statuses).toEqual(["submitting", "idle", "submitting", "succeeded"]);
  });

  it("ignores a rejection after a reset", async () => {
    const { calls, check } = slowCheck();
    const { form } = mountAge(check);
    const lost = form.submit();
    form.reset();
    calls[0]?.fail(new Error("late"));
    expect(await lost).toMatchObject({ status: "cancelled" });
    await settle();
    expect(form.status.get()).toEqual({ status: "idle" });
  });
});
