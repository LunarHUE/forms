import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { quietSaves } from "../submission/quiet-saves.js";
import { defineForm } from "./definition.js";
import { fieldRows } from "./field-rows.js";
import { fieldTiming } from "./field-timing.js";
import { mountForm } from "./headless.js";
import { withRowErrors, type RowSubmissionContext } from "./output-submission.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { mountFields, withOutput } from "./with-output.js";
import { withReject, withSubmission } from "./with-submission.js";

interface SaveArguments {
  auto: boolean;
}
interface Member {
  id: number;
  email: string;
  note: string;
}
interface Values {
  title: string;
  owner: { email: string; name: string };
  members: Member[];
}
type Errors = Parameters<RowSubmissionContext<Values, undefined, SaveArguments>["reject"]>[0];

const taken = { message: "Taken" };
const manual = { message: "Manual" };
const at = (index: number, error = taken) => ({ ...error, path: ["members", index, "email"] });
const [a, b, c]: [Member, Member, Member] = [
  { id: 1, email: "a", note: "" },
  { id: 2, email: "b", note: "" },
  { id: 3, email: "c", note: "" },
];
const fields = {
  title: field("", validate((value) => (value ? undefined : { message: "Required" }))),
  owner: { email: field("o"), name: field("") },
  members: each({ id: field(0), email: field(""), note: field("") }, { keyOf: ({ id }) => id }),
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const isAuto = ({ auto }: SaveArguments) => auto;
const engines = {
  joins: quietSaves(createSubmissionEngine, isAuto),
  latest: quietSaves(latestWins(createSubmissionEngine), isAuto),
};

/** A mounted form whose handler takes its next answer from `server`. The errors it answers with are rejected. */
function setup(use: keyof typeof engines = "joins") {
  const server: { answer: () => Errors | Promise<Errors> } = { answer: () => undefined };
  const definition = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors)({
    fields,
    defaultValues: { title: "Team", members: [a, b, c] },
    submitDefaults: { auto: false },
    onSubmit: async (_values, { reject }) => {
      const errors = await server.answer();
      if (errors) reject(errors);
    },
  });
  const { form } = mountFields({ definition, engine: engines[use], rows: fieldRows(), timing: fieldTiming() });
  const refuse = async (errors: Errors, auto = false) => {
    server.answer = () => errors;
    expect((await form.submit({ auto })).status).toBe("rejected");
    server.answer = () => undefined;
  };
  /** Starts a submit that waits for `release`. */
  const start = async (auto = false) => {
    const started = deferred<undefined>();
    const answer = deferred<Errors>();
    server.answer = () => {
      started.resolve(undefined);
      return answer.promise;
    };
    const attempt = form.submit({ auto });
    await started.promise;
    server.answer = () => undefined;
    return { attempt, release: (errors?: Errors) => { answer.resolve(errors); } };
  };
  const move = (from: number, to: number) => {
    const rows = form.rows("members");
    const row = rows.get().rows[from];
    if (!row) throw new Error(`There is no row ${from}.`);
    rows.move(row, to);
  };
  return { form, server, refuse, start, move };
}

const everywhere: Errors = { title: taken, members: taken, "owner.email": taken, "members.1.email": taken };

describe("a successful submit after a rejection", () => {
  it("clears top-level and nested errors in one commit, with the new status", async () => {
    const { form, refuse } = setup();
    await refuse(everywhere);
    expect(form.get().errors).toEqual({
      title: [taken],
      owner: [{ ...taken, path: ["owner", "email"] }],
      members: [taken, at(1)],
    });
    const seen: unknown[] = [];
    form.subscribe(({ errors }) => seen.push([errors, form.status.get().status]));
    form.status.subscribe(({ status }) => seen.push([status, form.get().errors]));
    expect((await form.submit()).status).toBe("succeeded");
    expect(seen).toEqual([["submitting", expect.objectContaining({ title: [taken] })], [{}, "succeeded"], ["succeeded", {}]]);
  });

  it("works without fields, and keeps one instance's errors apart from another's", async () => {
    let refuse = true;
    const definition = pipe(defineForm, withReject)({
      defaultValues: { title: "a" },
      onSubmit: (_values, { reject }) => { if (refuse) reject({ title: taken }); },
    });
    const [{ form }, { form: other }] = [mountForm({ definition, engine: createSubmissionEngine }), mountForm({ definition, engine: createSubmissionEngine })];
    await Promise.all([form.submit(), other.submit()]);
    refuse = false;
    await form.submit();
    expect(form.get().errors).toEqual({});
    expect(other.get().errors).toEqual({ title: [taken] });
  });

  it("keeps manual errors, even the same object as a rejected one", async () => {
    const { form, refuse } = setup();
    await refuse({ title: taken, "members.1.email": taken });
    const { title, members = [] } = form.get().errors;
    expect(title?.[0]).not.toBe(taken);
    form.field("title").setErrors([taken]);
    form.field("owner").setErrors([manual]);
    form.field("members").setErrors([manual, ...members, at(0, manual)]);
    await form.submit();
    expect(form.get().errors).toEqual({ title: [taken], owner: [manual], members: [manual, at(0, manual)] });
  });

  it("keeps an Error's message and class", async () => {
    const { form, refuse } = setup();
    class Refused extends Error {}
    await refuse({ title: new Refused("Taken") });
    const [error] = form.field("title").get().errors;
    expect(error).toBeInstanceOf(Refused);
    expect(error?.message).toBe("Taken");
    await form.submit();
    expect(form.get().errors).toEqual({});
  });

  it("keeps issues, errors and values that are newer than the submit", async () => {
    const { form, refuse, start } = setup();
    await refuse(everywhere);
    const { attempt, release } = await start();
    // Not an edit, so the rejected error stays beside the new issue.
    form.field("title").setValue("", { edited: false });
    expect(form.get().errors.title).toHaveLength(2);
    form.field("owner").setValue({ email: "o", name: "New" });
    form.field("owner").setErrors([...form.field("owner").get().errors, manual]);
    release();
    expect((await attempt).status).toBe("succeeded");
    const required = { message: "Required", path: ["title"] };
    expect(form.get().errors).toEqual({ title: [required], owner: [manual] });
    expect(form.get().issues).toEqual({ title: [required] });
    expect(form.get().values).toMatchObject({ title: "", owner: { name: "New" } });
  });

  it("does not wake the form's listeners when there is nothing to clear", async () => {
    const { form } = setup();
    form.field("title").setErrors([manual]);
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    await form.submit();
    expect(listener).not.toHaveBeenCalled();
  });

  it("settles and publishes when a listener throws or submits again", async () => {
    const { form, refuse } = setup();
    await refuse({ title: taken });
    const stop = form.subscribe(() => { throw new Error("listener"); });
    expect((await form.submit()).status).toBe("succeeded");
    expect(form.status.get().status).toBe("succeeded");
    expect(form.get().errors).toEqual({});
    stop();

    await refuse({ title: taken });
    let again: Promise<unknown> | undefined;
    form.subscribe(() => { again ??= form.submit(); });
    await form.submit();
    expect(form.status.get().status).toBe("submitting");
    expect(await again).toMatchObject({ status: "succeeded" });
    expect(form.status.get().status).toBe("succeeded");
  });
});

describe("moved errors", () => {
  it("are cleared after their rows moved, before and during the submit", async () => {
    const { form, refuse, start, move } = setup();
    await refuse({ "members.1.email": taken });
    move(1, 0);
    const { attempt, release } = await start();
    move(0, 2);
    form.field("members").setErrors([...form.field("members").get().errors, manual]);
    expect(form.get().errors.members).toEqual([at(2), manual]);
    release();
    await attempt;
    expect(form.get().errors).toEqual({ members: [manual] });
  });

  it("are cleared when they were given with a path and the rows moved them", async () => {
    const { form, refuse } = setup();
    await refuse({ members: at(1) });
    form.field("members").setErrors([...form.field("members").get().errors, at(0, manual)]);
    form.field("members").setValue([b, a, c], { edited: false });
    expect(form.get().errors.members).toEqual([at(0), at(1, manual)]);
    await form.submit();
    expect(form.get().errors.members).toEqual([at(1, manual)]);
  });

  it("are cleared after a move that rolled back", async () => {
    const { form, refuse, move } = setup();
    await refuse({ title: taken, "members.1.email": taken });
    const before = form.get();
    expect(() => form.run(() => {
      move(1, 0);
      form.field("title").setErrors([manual]);
      throw new Error("stop");
    })).toThrow("stop");
    expect(form.get()).toBe(before);
    await form.submit();
    expect(form.get().errors).toEqual({});
  });
});

describe("attempts that don't succeed", () => {
  it("leave the errors when they are invalid, fail or reject without errors", async () => {
    const { form, server, refuse } = setup();
    await refuse({ "members.1.email": taken });
    form.field("title").setValue("");
    expect((await form.submit()).status).toBe("invalid");
    form.field("title").setValue("Team");
    server.answer = () => { throw new Error("offline"); };
    expect((await form.submit()).status).toBe("failed");
    await refuse({});
    expect(form.get().errors).toEqual({ members: [at(1)] });
    await form.submit();
    expect(form.get().errors).toEqual({});
  });

  it("leave the errors when superseded, until the newer one succeeds", async () => {
    const { form, refuse, start } = setup("latest");
    await refuse({ title: taken, "members.1.email": taken });
    const first = await start();
    const second = await start();
    expect((await first.attempt).status).toBe("cancelled");
    const errors = { title: [taken], members: [at(1)] };
    expect(form.get().errors).toEqual(errors);
    first.release({ owner: taken });
    await Promise.resolve();
    expect(form.get().errors).toEqual(errors);
    second.release();
    expect((await second.attempt).status).toBe("succeeded");
    expect(form.get().errors).toEqual({});
  });

  it("have the errors they placed before being superseded cleared too", async () => {
    let attempts = 0;
    const definition = pipe(defineForm, withReject)({
      defaultValues: { title: "a" },
      onSubmit: (_values, { reject }) => {
        if (attempts++) return undefined;
        reject({ title: taken });
        return new Promise<undefined>(() => {});
      },
    });
    const { form } = mountForm({ definition, engine: latestWins(createSubmissionEngine) });
    const first = form.submit();
    await vi.waitFor(() => { expect(form.get().errors).toEqual({ title: [taken] }); });
    expect((await form.submit()).status).toBe("succeeded");
    expect((await first).status).toBe("cancelled");
    expect(form.get().errors).toEqual({});
  });

  it("write nothing after a reset cancels them", async () => {
    const { form, refuse, start } = setup();
    await refuse({ title: taken });
    const { attempt, release } = await start();
    form.reset();
    form.field("title").setErrors([manual]);
    release();
    expect((await attempt).status).toBe("cancelled");
    expect(form.get().errors).toEqual({ title: [manual] });
  });
});

describe("quiet saves", () => {
  it("keep a visible rejection's errors, which a visible success clears", async () => {
    const { form, refuse } = setup();
    await refuse({ title: taken, "members.1.email": taken });
    expect((await form.submit({ auto: true })).status).toBe("succeeded");
    expect(form.get().errors).toEqual({ title: [taken], members: [at(1)] });
    expect(form.status.get().status).toBe("rejected");
    await form.submit();
    expect(form.get().errors).toEqual({});
  });

  it("clear the errors of quiet rejections, moved ones too", async () => {
    const { form, refuse, move } = setup();
    await refuse({ title: taken });
    await refuse({ "members.1.email": taken }, true);
    move(1, 0);
    form.field("owner").setErrors([manual]);
    await form.submit({ auto: true });
    expect(form.get().errors).toEqual({ title: [taken], owner: [manual] });
    await refuse({ "members.1.email": taken }, true);
    await form.submit();
    expect(form.get().errors).toEqual({ owner: [manual] });
  });

  it("count as visible once a visible submit joins them", async () => {
    const { form, refuse, start } = setup();
    await refuse({ title: taken });
    const saved = await start(true);
    expect(form.submit()).toBe(saved.attempt);
    saved.release();
    await saved.attempt;
    expect(form.get().errors).toEqual({});

    const rejected = await start(true);
    expect(form.submit()).toBe(rejected.attempt);
    rejected.release({ title: taken });
    await rejected.attempt;
    await form.submit({ auto: true });
    expect(form.get().errors).toEqual({ title: [taken] });
  });
});
