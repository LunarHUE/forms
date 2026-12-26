import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import { defineForm } from "./definition.js";
import { fieldRows } from "./field-rows.js";
import { fieldTiming } from "./field-timing.js";
import { withRowErrors, type RowSubmissionContext } from "./output-submission.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { mountFields, withOutput } from "./with-output.js";
import { withReject, withSubmission } from "./with-submission.js";

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
interface Props {
  title: string;
  action: SaveArguments["action"];
}
interface Member {
  id: number;
  seats: string;
}
interface Values<Seats> {
  title: string;
  owner: { email: string };
  members: { id: number; seats: Seats }[];
}
type Context = RowSubmissionContext<Values<string>, Props, SaveArguments>;
type Submit = (values: Values<number>, ctx: Context) => unknown;

const engine = createSubmissionEngine;
const taken = { message: "Taken" };
const full = { message: "Full" };
const count: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (Number.isNaN(Number(value)) ? { issues: [{ message: "Not a number" }] } : { value: Number(value) }),
  },
};
const required = (value: string) => (value ? undefined : { message: "Required" });
const [a, b, c]: [Member, Member, Member] = [{ id: 1, seats: "1" }, { id: 2, seats: "2" }, { id: 3, seats: "3" }];

const fields = {
  title: field("", validate(required)),
  owner: { email: field("a@b.c") },
  members: each({ id: field(0), seats: schemaField(count, "") }, { keyOf: ({ id }) => id }),
};
const define = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>());
const defineNested = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A definition with nested rejection, and a function that mounts it with rows. */
function setup(submit: Submit, use: SubmissionEngine = engine) {
  const onSubmit = vi.fn<Submit>(submit);
  const definition = defineNested(({ title, action }: Props) => ({
    fields,
    defaultValues: { title, members: [a, b, c] },
    submitDefaults: { action, notify: false },
    onSubmit,
  }));
  const mount = (props: Props = { title: "Team", action: "draft" }) => mountFields({ definition, engine: use, rows: fieldRows() }, props);
  return { onSubmit, definition, mount };
}

type Form = ReturnType<ReturnType<typeof setup>["mount"]>["form"];

function moveRow(form: Form, from: number, to: number) {
  const rows = form.rows("members");
  const row = rows.get().rows[from];
  if (!row) throw new Error(`There is no row ${from}.`);
  rows.move(row, to);
}

/** A handler that waits, then rejects the second member's seats, and hands over what `reject` returned. */
function slowReject() {
  const started = deferred<undefined>();
  const release = deferred<undefined>();
  const report = deferred<ReturnType<Context["reject"]>>();
  const submit: Submit = async (_values, { reject }) => {
    started.resolve(undefined);
    await release.promise;
    report.resolve(reject({ "members.1.seats": full }));
  };
  return { submit, started: started.promise, release: () => { release.resolve(undefined); }, report: report.promise };
}

describe("arguments and output", () => {
  it("passes each instance's output, input, props and arguments to onSubmit", async () => {
    const { mount, onSubmit } = setup((values) => values.members.length);
    const one = { title: "One", action: "draft" } as const;
    const two = { title: "Two", action: "publish" } as const;
    const [first, second] = [mount(one).form, mount(two).form];
    first.rows("members").replace([b]);

    expect(await first.submit({ action: "publish" })).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: 1 });
    expect(await first.submit()).toMatchObject({ intent: { action: "draft", notify: false } });
    expect(await second.submit({ notify: true })).toEqual({ status: "succeeded", intent: { action: "publish", notify: true }, result: 3 });
    expect(onSubmit).toHaveBeenCalledTimes(3);
    const [values, context] = onSubmit.mock.calls[0] ?? [];
    expect(values).toEqual({ title: "One", owner: { email: "a@b.c" }, members: [{ id: 2, seats: 2 }] });
    expect(context).toMatchObject({ input: { members: [b] }, props: one, intent: { action: "publish", notify: false } });
    expect(onSubmit.mock.calls[2]?.[1].props).toEqual(two);
  });

  it("settles refused values with the arguments, without calling onSubmit", async () => {
    const { mount, onSubmit } = setup(() => "saved");
    const { form } = mount({ title: "", action: "draft" });
    expect(await form.submit({ notify: true })).toEqual({ status: "invalid", reason: "validation", intent: { action: "draft", notify: true } });
    expect(form.get().errors).toEqual({ title: [{ message: "Required", path: ["title"] }] });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("passes required arguments on, without rows", async () => {
    const definition = define({ fields, defaultValues: { title: "Team" }, onSubmit: (_, { intent }) => intent.action });
    const { form } = mountFields({ definition, engine });
    expect(await form.submit({ action: "publish", notify: true })).toEqual({
      status: "succeeded",
      intent: { action: "publish", notify: true },
      result: "publish",
    });
    expect(form).not.toHaveProperty("rows");
  });
});

describe("reject without withRowErrors", () => {
  it("places top-level errors and reports nested names as unknown", async () => {
    const reports: unknown[] = [];
    const fromServer: Record<string, { message: string }> = { title: taken, "members.0.seats": full };
    const definition = pipe(defineForm, withFields, withOutput, withReject)({
      fields,
      defaultValues: { title: "Team", members: [a] },
      onSubmit: (_values, { intent, reject }) => reports.push(intent, reject(fromServer)),
    });
    const { form } = mountFields({ definition, engine });
    expect(await form.submit()).toEqual({ status: "rejected", intent: undefined });
    expect(form.get().errors).toEqual({ title: [taken] });
    expect(reports).toEqual([undefined, { applied: ["title"], unapplied: [{ name: "members.0.seats", reason: "unknown", errors: [full] }] }]);
  });
});

describe("withRowErrors", () => {
  it("places top-level, group and row errors and keeps the instances apart", async () => {
    const reports: unknown[] = [];
    const { mount } = setup((_values, { reject }) => {
      reports.push(reject({ title: taken, "owner.email": taken, "members.2.seats": full, "members.7.seats": full }));
    });
    const [{ form }, other] = [mount(), mount().form];
    expect((await form.submit()).status).toBe("rejected");
    expect(form.get().errors).toEqual({
      title: [taken],
      owner: [{ ...taken, path: ["owner", "email"] }],
      members: [{ ...full, path: ["members", 2, "seats"] }],
    });
    expect(reports).toEqual([
      {
        applied: [
          { name: "title", path: ["title"] },
          { name: "owner.email", path: ["owner", "email"] },
          { name: "members.2.seats", path: ["members", 2, "seats"] },
        ],
        unapplied: [{ name: "members.7.seats", reason: "unknown", errors: [full] }],
      },
    ]);
    expect(other.get().errors).toEqual({});
    expect(other.status.get()).toEqual({ status: "idle" });
  });

  it("follows a row that moves during the submission and again after it", async () => {
    const slow = slowReject();
    const { form } = setup(slow.submit).mount();
    const attempt = form.submit();
    await slow.started;
    moveRow(form, 1, 0);
    slow.release();
    expect((await attempt).status).toBe("rejected");
    expect(await slow.report).toEqual({ applied: [{ name: "members.1.seats", path: ["members", 0, "seats"] }], unapplied: [] });
    expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 0, "seats"] }]);

    form.field("members").setValue([a, c, b], { edited: false });
    expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 2, "seats"] }]);
    // A move the user makes is an edit, which clears user errors as in any field.
    moveRow(form, 2, 0);
    expect(form.get().errors).toEqual({});
  });

  it("follows a row through the declared keyOf in a form without rows", async () => {
    const slow = slowReject();
    const { definition } = setup(slow.submit);
    const { form } = mountFields({ definition, engine }, { title: "Team", action: "draft" });
    const attempt = form.submit();
    await slow.started;
    form.field("members").setValue([c, a, { ...b }]);
    slow.release();
    await attempt;
    expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 2, "seats"] }]);
  });

  it("reports a row that was edited or removed during the submission", async () => {
    const [edited, removed] = [slowReject(), slowReject()];
    const first = setup(edited.submit).mount().form;
    const second = setup(removed.submit).mount().form;
    const attempts = [first.submit(), second.submit()];
    await Promise.all([edited.started, removed.started]);
    first.field("members").setValue([a, { ...b, seats: "9" }, c]);
    second.field("members").setValue([a, c]);
    edited.release();
    removed.release();

    expect((await Promise.all(attempts)).map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(await edited.report).toEqual({
      applied: [],
      unapplied: [{ name: "members.1.seats", reason: "changed", path: ["members", 1, "seats"], errors: [full] }],
    });
    expect(await removed.report).toEqual({ applied: [], unapplied: [{ name: "members.1.seats", reason: "removed", errors: [full] }] });
    expect([first.get().errors, second.get().errors]).toEqual([{}, {}]);
  });

  it.each(["reset", "dispose"] as const)("writes nothing when a %s cancels the submission", async (how) => {
    const slow = slowReject();
    const { form, dispose } = setup(slow.submit).mount();
    const attempt = form.submit({ action: "publish" });
    await slow.started;
    if (how === "reset") form.reset();
    else dispose();
    slow.release();
    expect(await attempt).toEqual({ status: "cancelled", intent: { action: "publish", notify: false } });
    expect(await slow.report).toBeUndefined();
    expect(form.get().errors).toEqual({});
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("drops a placed error on edit, so a corrected form submits", async () => {
    let refuse = true;
    const { mount } = setup((values, { reject }) => {
      if (refuse) reject({ "members.0.seats": full });
      return values.members[0]?.seats;
    });
    const { form } = mount();
    expect((await form.submit()).status).toBe("rejected");
    expect(form.get().errors.members).toHaveLength(1);
    refuse = false;
    form.field("members").setValue([{ ...a, seats: "8" }, b, c]);
    expect(form.get().errors).toEqual({});
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: 8 });
  });

  it("works with an injected engine", async () => {
    const intents: unknown[] = [];
    const custom: SubmissionEngine = (hooks) => {
      const inner = createSubmissionEngine(hooks);
      return {
        submit(intent) {
          intents.push(intent);
          return inner.submit(intent);
        },
        cancel: () => { inner.cancel(); },
      };
    };
    const { form } = setup((_values, { reject }) => { reject({ "members.0.seats": full }); }, custom).mount();
    expect((await form.submit({ notify: true })).status).toBe("rejected");
    expect(intents).toEqual([{ action: "draft", notify: true }]);
    expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 0, "seats"] }]);
  });
});

describe("onSubmit's signal", () => {
  it.each(["reset", "dispose"] as const)("aborts on %s, beside the arguments and reject", async (how) => {
    const started = deferred<undefined>();
    const { mount, onSubmit } = setup(() => {
      started.resolve(undefined);
      return new Promise(() => {});
    });
    const mounted = mount();
    const attempt = mounted.form.submit();
    await started.promise;
    const signal = onSubmit.mock.calls[0]?.[1].signal;
    expect(signal?.aborted).toBe(false);
    if (how === "reset") mounted.form.reset();
    else mounted.dispose();
    expect(signal?.aborted).toBe(true);
    expect((await attempt).status).toBe("cancelled");
  });

  it("reaches a definition without a submission step, fresh for each attempt", async () => {
    const signals: PlatformAbortSignal[] = [];
    const definition = pipe(defineForm, withFields, withOutput)({
      fields,
      defaultValues: { title: "Team" },
      onSubmit: (_values, { signal }) => {
        signals.push(signal);
        if (signals.length === 1) form.reset();
      },
    });
    const { form } = mountFields({ definition, engine });
    expect((await form.submit()).status).toBe("cancelled");
    expect((await form.submit()).status).toBe("succeeded");
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  });
});

it("submits transformed rows with the chosen intent after a timed correction", async () => {
  const definition = defineNested({
    fields,
    defaultValues: { members: [a, b] },
    submitDefaults: { action: "draft", notify: false },
    onSubmit: (values, { intent, reject }) => {
      expect(intent.action).toBe("publish");
      expect(values.members[0]?.seats).toBe(2);
      reject({ "members.0.seats": full });
    },
  });
  const { form, dispose } = mountFields({ definition, engine, rows: fieldRows(), timing: fieldTiming() });
  expect(await form.submit()).toMatchObject({ status: "invalid" });
  form.field("title").setValue("Team");
  expect(form.field("title").get().errors).toEqual([]);
  form.rows("members").replace([b, a]);
  expect(await form.submit({ action: "publish" })).toMatchObject({ status: "rejected" });
  expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 0, "seats"] }]);
  dispose();
});
