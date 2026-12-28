import { describe, expect, it, vi } from "vitest";
import { field, validate } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import { mountDefinition } from "../fixtures/mount.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { define } from "./define.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withEngine } from "./with-engine.js";
import { withFields } from "./with-fields.js";
import { withReject, withSubmission, type SubmissionContext } from "./with-submission.js";
import { withValidation } from "./with-validation.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
interface Values {
  title: string;
  body: string;
}
interface Props {
  id: string;
  action: SaveArguments["action"];
}
type Context = SubmissionContext<Values, Props, SaveArguments>;

const defineSave = pipe(define, withSubmission<SaveArguments>());
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// A click handler typed `() => void` is still called with the event.
const click = (submit: () => unknown) => Reflect.apply(submit, undefined, [{ type: "click" }]);

const taken = { message: "Taken" };

function setup(onSubmit: (values: Values, ctx: Context) => unknown = () => "saved", use: SubmissionEngine = createSubmissionEngine) {
  const config = vi.fn<(props: Props) => { defaultValues: Values; submitDefaults: SaveArguments; onSubmit: typeof onSubmit }>(({ id, action }: Props) => ({
    defaultValues: { title: id, body: "" },
    submitDefaults: { action, notify: false },
    onSubmit,
  }));
  const definition = pipe(withEngine(use), withSubmission<SaveArguments>())(config);
  return { config, mount: (props: Props = { id: "a", action: "draft" }) => mountDefinition(definition, props) };
}

describe("arguments", () => {
  it("fills each instance's defaults in, and keeps its props apart", async () => {
    const seen: unknown[] = [];
    const { config, mount } = setup((_values, { intent, props }) => seen.push([props, intent]));
    const a = { id: "a", action: "draft" } as const;
    const b = { id: "b", action: "publish" } as const;
    const first = mount(a).form;
    const second = mount(b).form;

    await first.submit({ action: "publish", notify: true });
    await second.submit({ notify: true });
    await first.submit();
    await second.submit();

    expect(seen).toEqual([
      [a, { action: "publish", notify: true }],
      [b, { action: "publish", notify: true }],
      [a, { action: "draft", notify: false }],
      [b, { action: "publish", notify: false }],
    ]);
    expect(config).toHaveBeenCalledTimes(2);
  });

  it("reads the defaults when the form is mounted", async () => {
    const submitDefaults: SaveArguments = { action: "draft", notify: false };
    const definition = defineSave({ defaultValues: { title: "" }, submitDefaults });
    const { form } = mountDefinition(definition);
    submitDefaults.action = "publish";
    expect(await form.submit()).toMatchObject({ intent: { action: "draft", notify: false } });
    expect(await mountDefinition(definition).form.submit()).toMatchObject({ intent: { action: "publish" } });
  });

  it("passes required arguments through the settlement and status", async () => {
    const { form } = mountDefinition(defineSave({ defaultValues: { title: "" }, onSubmit: (_, { intent }) => intent.action }));
    const args: SaveArguments = { action: "publish", notify: true };
    const settled = form.submit(args);
    args.action = "draft";
    const expected = { status: "succeeded", intent: { action: "publish", notify: true }, result: "publish" };
    expect(await settled).toEqual(expected);
    expect(form.status.get()).toEqual(expected);
  });

  it("joins a pending submission and keeps the first arguments", async () => {
    const pending = deferred<string>();
    const onSubmit = vi.fn<() => Promise<string>>(() => pending.promise);
    const { form } = setup(onSubmit).mount();
    const first = form.submit({ action: "publish" });
    expect(form.submit({ notify: true })).toBe(first);
    pending.resolve("saved");
    expect(await first).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: "saved" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("settles a refused form with its arguments", async () => {
    const definition = pipe(define, withFields, withValidation, withSubmission<SaveArguments>())({
      fields: { title: field("", validate(() => ({ message: "Required" }))) },
      submitDefaults: { action: "draft", notify: false },
    });
    const { form } = mountDefinition(definition);
    expect(await form.submit()).toEqual({ status: "invalid", reason: "validation", intent: { action: "draft", notify: false } });
  });
});

describe("reject", () => {
  it("places errors on unchanged fields and reports the rest", async () => {
    const reports: unknown[] = [];
    const { mount } = setup((_values, { reject }) => {
      form.field("body").setValue("newer");
      const errors: Record<string, typeof taken> = { title: taken, body: taken, slug: taken };
      reports.push(reject(errors));
    });
    const { form } = mount();
    const other = mount({ id: "b", action: "draft" }).form;

    expect(await form.submit()).toEqual({ status: "rejected", intent: { action: "draft", notify: false } });
    expect(form.status.get().status).toBe("rejected");
    expect(form.get().errors).toEqual({ title: [taken] });
    expect(reports).toEqual([
      {
        applied: ["title"],
        unapplied: [
          { name: "body", reason: "changed", errors: [taken] },
          { name: "slug", reason: "unknown", errors: [taken] },
        ],
      },
    ]);
    expect(other.get().errors).toEqual({});
    expect(other.status.get()).toEqual({ status: "idle" });
  });

  it("compares the input when onSubmit gets a transformed output", async () => {
    const outputs: unknown[] = [];
    const count: StandardSchemaV1<string, number> = {
      "~standard": { version: 1, vendor: "test", validate: async (value) => ({ value: Number(value) }) },
    };
    const definition = pipe(define, withFields, withValidation, withSubmission<SaveArguments>())({
      fields: { count: schemaField(count, "1") },
      submitDefaults: { action: "draft", notify: false },
      onSubmit: (values, { input, reject }) => {
        outputs.push(values, input, reject({ count: { message: "Too many" } }));
      },
    });
    const { form } = mountDefinition(definition);
    expect((await form.submit()).status).toBe("rejected");
    expect(outputs).toEqual([{ count: 1 }, { count: "1" }, { applied: ["count"], unapplied: [] }]);
    expect(form.field("count").get().errors).toEqual([{ message: "Too many" }]);
  });

  it("rejects without errors", async () => {
    const reports: unknown[] = [];
    const { form } = setup((_values, { reject }) => { reports.push(reject()); }).mount();
    expect((await form.submit()).status).toBe("rejected");
    expect(form.get().errors).toEqual({});
    expect(reports).toEqual([{ applied: [], unapplied: [] }]);
  });

  it("settles as rejected when the handler returns the report, and keeps an undefined success", async () => {
    const { form } = mountDefinition(pipe(define, withReject)({
      defaultValues: { email: "" },
      onSubmit: ({ email }, { reject }) => {
        if (!email) return reject({ email: taken });
        return email === "skip" ? undefined : email;
      },
    }));
    expect(await form.submit()).toEqual({ status: "rejected", intent: undefined });
    expect(form.get().errors).toEqual({ email: [taken] });
    form.field("email").setValue("skip");
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: undefined });
    form.field("email").setValue("ada");
    expect(await form.submit()).toEqual({ status: "succeeded", intent: undefined, result: "ada" });
  });

  it.each(["reset", "dispose"] as const)("writes nothing after a %s", async (how) => {
    const release = deferred<undefined>();
    const late = deferred<unknown>();
    const { form, dispose } = setup(async (_values, { reject }) => {
      await release.promise;
      late.resolve(reject({ title: taken }));
    }).mount();
    const attempt = form.submit({ action: "publish" });
    await Promise.resolve();
    if (how === "reset") form.reset();
    else dispose();
    release.resolve(undefined);

    expect(await attempt).toEqual({ status: "cancelled", intent: { action: "publish", notify: false } });
    expect(await late.promise).toEqual({ applied: [], unapplied: [] });
    expect(form.get().errors).toEqual({});
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("leaves a newer submission alone when an older one rejects late", async () => {
    const contexts: Context[] = [];
    const pending = deferred<string>();
    const { form } = setup((_values, ctx) => {
      contexts.push(ctx);
      return pending.promise;
    }).mount();
    void form.submit({ action: "publish" });
    await Promise.resolve();
    form.reset();
    const second = form.submit();
    await Promise.resolve();
    expect(contexts).toHaveLength(2);
    expect(contexts[0]?.reject({ title: taken })).toEqual({ applied: [], unapplied: [] });
    pending.resolve("saved");
    expect(await second).toEqual({ status: "succeeded", intent: { action: "draft", notify: false }, result: "saved" });
    expect(contexts[1]?.reject({ title: taken })).toEqual({ applied: [], unapplied: [] });
    expect(form.get().errors).toEqual({});
  });

  it("cancels a submit after dispose with its arguments", async () => {
    const onSubmit = vi.fn<() => void>();
    const { form, dispose } = setup(onSubmit).mount();
    dispose();
    expect(await form.submit({ notify: true })).toEqual({ status: "cancelled", intent: { action: "draft", notify: true } });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

it("works with an injected engine that keeps its state on the context", async () => {
  const intents: unknown[] = [];
  // It runs one attempt, and its `reject` needs `this`.
  const custom: SubmissionEngine = (hooks) => ({
    async submit(intent) {
      intents.push(intent);
      const signal = { aborted: false, reason: undefined, throwIfAborted() {}, addEventListener() {}, removeEventListener() {} };
      const snapshot = await hooks.prepare(signal, intent);
      if (!snapshot) return { status: "invalid", reason: "validation", intent };
      const context = {
        input: snapshot.input,
        intent,
        signal,
        rejected: false,
        reject(errors?: Parameters<NonNullable<typeof hooks.place>>[1]) {
          this.rejected = true;
          return errors === undefined ? undefined : hooks.place?.(this.input, errors);
        },
      };
      const result = await hooks.execute(snapshot.output, context);
      return context.rejected ? { status: "rejected", intent } : { status: "succeeded", intent, result };
    },
    cancel() {},
  });
  const { form } = setup((_values, { intent, reject }) => (intent.notify ? reject({ title: taken }) : "saved"), custom).mount();
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "saved" });
  expect(await form.submit({ notify: true })).toMatchObject({ status: "rejected" });
  expect(form.get().errors).toEqual({ title: [taken] });
  expect(intents).toEqual([{ action: "draft", notify: false }, { action: "draft", notify: true }]);
});

describe("composition", () => {
  it("adds reject alone and ignores what submit is called with", async () => {
    const seen: unknown[] = [];
    const login = pipe(define, withReject)({
      defaultValues: { email: "" },
      onSubmit: (_values, { intent, reject }) => seen.push(intent, reject({ email: taken })),
    });
    const { form } = mountDefinition(login);
    expect(await click(form.submit)).toEqual({ status: "rejected", intent: undefined });
    expect(seen).toEqual([undefined, { applied: ["email"], unapplied: [] }]);
  });

  it("leaves an ordinary form's submit and context alone", async () => {
    const onSubmit = vi.fn<() => number>(() => 1);
    const { form } = mountDefinition(define({ defaultValues: { title: "" }, onSubmit }));
    expect(await click(form.submit)).toEqual({ status: "succeeded", intent: undefined, result: 1 });
    expect(onSubmit.mock.calls).toEqual([[{ title: "" }, { input: { title: "" }, props: undefined, signal: expect.objectContaining({ aborted: false }) }]]);
  });

  it("keeps earlier options and fields", async () => {
    interface Summary extends ConfigOption {
      readonly summary: string;
    }
    const definition = pipe(define, configOption<Summary>("summary"), withFields, withSubmission<SaveArguments>())({
      fields: { title: field("Hello") },
      summary: "Post",
      submitDefaults: { action: "draft", notify: false },
      onSubmit: (values, { intent }) => `${intent.action} ${values.title}`,
    });
    expect(definition.resolve()).toMatchObject({ summary: "Post", defaultValues: { title: "Hello" } });
    expect(await mountDefinition(definition).form.submit()).toMatchObject({ result: "draft Hello" });
  });

  it("refuses an option that already has its name", () => {
    interface Taken extends ConfigOption {
      readonly submitDefaults: string;
    }
    const earlier = pipe(define, configOption<Taken>("submitDefaults"));
    // @ts-expect-error The types refuse it too.
    expect(() => withReject(earlier)).toThrow('Option "submitDefaults" is already defined.');
  });
});
