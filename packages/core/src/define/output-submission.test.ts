import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import { mountDefinition } from "../fixtures/mount.js";
import { define } from "./define.js";
import { fieldTiming } from "./field-timing.js";
import type { RowSubmissionContext } from "./output-submission.js";
import { pipe } from "./pipe.js";
import { withEngine } from "./with-engine.js";
import { withFields } from "./with-fields.js";
import { withRowErrors } from "./with-row-errors.js";
import { withRows } from "./with-rows.js";
import { withReject, withSubmission } from "./with-submission.js";
import { withTimedValidation, withValidation } from "./with-validation.js";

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
  owner: fieldset({ email: field("a@b.c") }),
  members: each({ id: field(0), seats: schemaField(count, "") }, { keyOf: ({ id }) => id }),
};
const nestedWith = (engine: SubmissionEngine) => pipe(withEngine(engine), withFields, withRows, withValidation, withSubmission<SaveArguments>(), withRowErrors);
const defineNested = nestedWith(createSubmissionEngine);
/** Without `withRows`. */
const defineLoose = pipe(define, withFields, withValidation, withSubmission<SaveArguments>(), withRowErrors);
const defineTimed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), withSubmission<SaveArguments>(), withRowErrors);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const teamProps: Props = { title: "Team", action: "draft" };

/** A config with nested rejection, and a function that mounts it with rows. */
function setup(submit: Submit, engine: SubmissionEngine = createSubmissionEngine) {
  const onSubmit = vi.fn<Submit>(submit);
  const config = ({ title, action }: Props) => ({
    fields,
    defaultValues: { title, members: [a, b, c] },
    submitDefaults: { action, notify: false },
    onSubmit,
  });
  const definition = nestedWith(engine)(config);
  const mount = (props: Props = teamProps) => mountDefinition(definition, props);
  return { onSubmit, config, mount };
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
    first.field("members").setValue([b]);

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
    const defineSaved = pipe(define, withFields, withValidation, withSubmission<SaveArguments>());
    const { form } = mountDefinition(defineSaved({ fields, defaultValues: { title: "Team" }, onSubmit: (_, { intent }) => intent.action }));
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
    const definition = pipe(define, withFields, withValidation, withReject)({
      fields,
      defaultValues: { title: "Team", members: [a] },
      onSubmit: (_values, { intent, reject }) => reports.push(intent, reject(fromServer)),
    });
    const { form } = mountDefinition(definition);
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
    moveRow(form, 2, 0);
    expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 0, "seats"] }]);
  });

  it("follows a row through the declared keyOf in a form without rows", async () => {
    const slow = slowReject();
    const { config } = setup(slow.submit);
    const { form } = mountDefinition(defineLoose(config), teamProps);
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
    expect(await slow.report).toEqual({ applied: [], unapplied: [] });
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
    const definition = pipe(define, withFields, withValidation)({
      fields,
      defaultValues: { title: "Team" },
      onSubmit: (_values, { signal }) => {
        signals.push(signal);
        if (signals.length === 1) form.reset();
      },
    });
    const { form } = mountDefinition(definition);
    expect((await form.submit()).status).toBe("cancelled");
    expect((await form.submit()).status).toBe("succeeded");
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  });
});

it("submits transformed rows with the chosen intent after a timed correction", async () => {
  const definition = defineTimed({
    fields,
    defaultValues: { members: [a, b] },
    submitDefaults: { action: "draft", notify: false },
    onSubmit: (values, { intent, reject }) => {
      expect(intent.action).toBe("publish");
      expect(values.members[0]?.seats).toBe(2);
      reject({ "members.0.seats": full });
    },
  });
  const { form, dispose } = mountDefinition(definition);
  expect(await form.submit()).toMatchObject({ status: "invalid" });
  form.field("title").setValue("Team");
  expect(form.field("title").get().errors).toEqual([]);
  form.field("members").setValue([b, a]);
  expect(await form.submit({ action: "publish" })).toMatchObject({ status: "rejected" });
  expect(form.get().errors.members).toEqual([{ ...full, path: ["members", 0, "seats"] }]);
  dispose();
});

/** The seats of one team, in order and reversed, and an error of one. */
const seats = () => Array.from({ length: 10 }, (_, id) => ({ id, name: "x" }));
const reversed = () => seats().map((_, index, all) => all[all.length - 1 - index] ?? { id: -1, name: "" });
const seatAt = (team: number, index: number) => ({ ...taken, path: ["teams", team, "seats", index, "name"] });

const at = (index: number, error = full) => ({ ...error, path: ["members", index, "seats"] });

/** A mounted form whose server refused `errors`. */
async function rejected(errors: Parameters<Context["reject"]>[0]) {
  const mounted = setup((_values, { reject }) => { reject(errors); }).mount();
  expect((await mounted.form.submit()).status).toBe("rejected");
  return mounted.form;
}

describe("nested errors after a rejection", () => {
  it("follow their rows through moves, inserts and removals of others, in one commit each", async () => {
    const form = await rejected({ "members.0.seats": taken, "members.1.seats": full });
    const seen: unknown[] = [];
    form.subscribe(({ values, errors }) => seen.push([values.members.map(({ id }) => id), errors.members]));
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("There are no rows.");
    rows.move(second, 2);
    rows.insert(0, { id: 4, seats: "4" });
    rows.remove(first);
    rows.move(second, 0);
    rows.remove(second);
    expect(seen).toEqual([
      [[1, 3, 2], [at(0, taken), at(2)]],
      [[4, 1, 3, 2], [at(1, taken), at(3)]],
      [[4, 3, 2], [at(2)]],
      [[2, 4, 3], [at(0)]],
      [[4, 3], undefined],
    ]);
    // A row that comes back is a new one.
    rows.insert(0, b);
    expect(form.get().errors).toEqual({});
  });

  it("stay on edits beside their field and go when it changes, in groups too", async () => {
    const definition = defineNested({
      fields: { owner: fieldset({ email: field("a@b.c"), name: field("") }), members: each({ id: field(0), seats: field(""), note: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ ...a, note: "" }, { ...b, note: "" }] },
      onSubmit: (_values, { reject }) => { reject({ "owner.email": taken, "members.1.seats": full, "members.0": taken }); },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    const { errors } = form.get();
    expect(errors.members).toEqual([at(1), { ...taken, path: ["members", 0] }]);
    form.field("owner").setValue({ email: "a@b.c", name: "Ada" });
    expect(form.get().errors.owner?.[0]).toBe(errors.owner?.[0]);
    form.field("owner").setValue({ email: "x@b.c", name: "Ada" });
    expect(form.get().errors.owner).toBeUndefined();

    const [first, second] = form.get().values.members;
    if (!first || !second) throw new Error("There are no rows.");
    form.field("members").setValue([first, { ...second, note: "Hi" }]);
    expect(form.get().errors.members).toEqual(errors.members);
    // The error about the whole first row goes with any edit of it.
    form.field("members").setValue([{ ...second, note: "Ho" }, { ...first, note: "Hi" }]);
    expect(form.get().errors.members).toEqual([at(0)]);
    form.field("members").setValue([{ ...second, seats: "9" }]);
    expect(form.get().errors).toEqual({});
    // Going back to the refused value doesn't bring the error back.
    form.field("members").setValue([second]);
    expect(form.get().errors).toEqual({});
  });

  it("work without rows and drop what a repeated key makes ambiguous", async () => {
    const { config } = setup((_values, { reject }) => { reject({ "members.1.seats": full }); });
    const { form } = mountDefinition(defineLoose(config), teamProps);
    await form.submit();
    form.field("members").setValue([{ ...b }, a]);
    expect(form.get().errors.members).toEqual([at(0)]);
    // Not an edit, so even a changed value keeps its error.
    form.field("members").setValue([a, { ...b, seats: "9" }], { edited: false });
    expect(form.get().errors.members).toEqual([at(1)]);
    form.field("members").setValue([{ ...b, seats: "9" }, { ...b, seats: "9" }]);
    expect(form.get().errors).toEqual({});
  });

  it.each([50, 400])("follow %i rows that all have one, reading each key a fixed number of times", async (size) => {
    const keyOf = vi.fn<(member: Member) => number>(({ id }) => id);
    const names = Array.from({ length: size }, (_, index) => `members.${index}.seats` as const);
    const definition = defineNested({
      fields: { members: each({ id: field(0), seats: field("") }, { keyOf }) },
      defaultValues: { members: names.map((_, id) => ({ id, seats: "1" })) },
      onSubmit: (_values, { reject }) => { reject(Object.fromEntries(names.map((name) => [name, full]))); },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    const placed = form.get().errors.members;
    expect(placed).toEqual(names.map((_, index) => at(index)));
    const rows = form.rows("members");
    const [first] = rows.get().rows;
    if (!first) throw new Error("There are no rows.");

    keyOf.mockClear();
    expect(() => form.run(() => {
      rows.move(first, size);
      throw new Error("stop");
    })).toThrow("stop");
    expect(form.get().errors.members).toBe(placed);
    const reads = keyOf.mock.calls.length;
    expect(reads).toBeLessThan(30 * size);

    keyOf.mockClear();
    rows.move(first, size);
    // Nothing is left over from the move that was undone.
    expect(keyOf).toHaveBeenCalledTimes(reads);
    expect(form.get().errors.members).toEqual(names.map((_, index) => at((index || size) - 1)));
    rows.set(first, { id: 0, seats: "2" });
    expect(form.get().errors.members).toHaveLength(size - 1);
  });

  it("stay with an edited row without keyOf, until their own field changes", async () => {
    const definition = defineNested({
      fields: { members: each({ id: field(0), seats: field("") }) },
      defaultValues: { members: [a, b, c] },
      onSubmit: (_values, { reject }) => { reject({ "members.1.seats": full }); },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    const rows = form.rows("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("There are no rows.");
    rows.move(second, 0);
    expect(rows.get().rows.slice(0, 2)).toEqual([second, first]);
    expect(form.get().errors.members).toEqual([at(0)]);
    rows.set(first, { ...a, seats: "7" });
    expect(form.get().errors.members).toEqual([at(0)]);
    rows.set(second, { ...b, id: 9 });
    expect(form.get().errors.members).toEqual([at(0)]);
    rows.set(second, { ...b, seats: "9" });
    expect(form.get().errors).toEqual({});
  });

  it("follow a row inside a row that moves", async () => {
    const seat = each({ id: field(0), name: field("") }, { keyOf: ({ id }) => id });
    const [x, y] = [{ id: 1, name: "x" }, { id: 2, name: "y" }];
    const definition = defineNested({
      fields: { teams: each({ id: field(0), seats: seat }, { keyOf: ({ id }) => id }) },
      defaultValues: { teams: [{ id: 1, seats: [x, y] }, { id: 2, seats: [x, y] }] },
      onSubmit: (_values, { reject }) => { reject({ "teams.0.seats.1.name": taken }); },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    const teams = form.field("teams");
    teams.setValue([{ id: 2, seats: [x, y] }, { id: 1, seats: [y, x] }]);
    expect(teams.get().errors).toEqual([{ ...taken, path: ["teams", 1, "seats", 0, "name"] }]);
    teams.setValue([{ id: 1, seats: [x, y] }], { edited: false });
    expect(teams.get().errors).toEqual([{ ...taken, path: ["teams", 0, "seats", 1, "name"] }]);
    teams.setValue([{ id: 1, seats: [x] }]);
    expect(teams.get().errors).toEqual([]);
  });

  it.each([50, 400])("are placed on %i rows that moved during the submission, with as few reads", async (size) => {
    const keyOf = vi.fn<(member: Member) => number>(({ id }) => id);
    const names = Array.from({ length: size }, (_, index) => `members.${index}.seats` as const);
    const definition = defineLoose({
      fields: { members: each({ id: field(0), seats: field("") }, { keyOf }) },
      defaultValues: { members: names.map((_, id) => ({ id, seats: "1" })) },
      onSubmit: (_values, { reject }) => {
        const members = form.get().values.members.slice();
        form.field("members").setValue([...members.slice(1), ...members.slice(0, 1)]);
        keyOf.mockClear();
        reject(Object.fromEntries(names.map((name) => [name, full])));
      },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    expect(keyOf.mock.calls.length).toBeLessThan(30 * size);
    expect(form.get().errors.members).toEqual(names.map((_, index) => at((index || size) - 1)));
  });

  it.each([
    // `withRows` refuses a repeated key. Without it, neither of the two rows can be told from the other.
    { made: "with rows", defineTeams: defineNested, id: 10, left: [9, 8, 7, 6, 5, 4, 3, 2, 1] },
    { made: "without rows", defineTeams: defineLoose, id: 8, left: [9, 8, 7, 6, 5, 4, 3, 2] },
  ])("follow many rows inside rows that move, and drop only the lost ones, $made", async ({ defineTeams, id: other, left }) => {
    const seat = each({ id: field(0), name: field("") }, { keyOf: ({ id }) => id });
    // Every team has the same seat keys, so an index must not mix the teams up.
    const names = [0, 1, 2].flatMap((team) => seats().map(({ id }) => `teams.${team}.seats.${id}.name` as const));
    const definition = defineTeams({
      fields: { teams: each({ id: field(0), seats: seat }, { keyOf: ({ id }) => id }) },
      defaultValues: { teams: [0, 1, 2].map((id) => ({ id, seats: seats() })) },
      onSubmit: (_values, { reject }) => { reject(Object.fromEntries(names.map((name) => [name, taken]))); },
    });
    const { form } = mountDefinition(definition);
    await form.submit({ action: "draft", notify: false });
    const teams = form.field("teams");
    expect(teams.get().errors).toHaveLength(30);
    // Team 2 comes first with its seats reversed. In team 0, seat 9 now has another key.
    teams.setValue([
      { id: 2, seats: reversed() },
      { id: 0, seats: reversed().map((item) => (item.id === 9 ? { ...item, id: other } : item)) },
      { id: 1, seats: seats().slice(1) },
    ]);
    expect(teams.get().errors).toEqual([
      ...left.map((index) => seatAt(1, index)),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => seatAt(2, index)),
      ...[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((index) => seatAt(0, index)),
    ]);
  });

  it("leave top-level and plain user errors as they were", async () => {
    const plain = { message: "Plain" };
    const form = await rejected({ members: { message: "Too many" }, "members.1.seats": full, title: taken });
    const members = form.field("members");
    members.setErrors([...members.get().errors, plain]);
    members.setValue([c, a, b], { edited: false });
    expect(members.get().errors).toEqual([{ message: "Too many" }, at(2), plain]);
    moveRow(form, 2, 0);
    expect(members.get().errors).toEqual([at(0)]);
    members.setErrors([plain]);
    moveRow(form, 0, 1);
    expect(members.get().errors).toEqual([]);
    form.field("title").setValue("Other");
    expect(form.get().errors).toEqual({});
  });

  it("roll back with their rows, survive a refused write and go on reset", async () => {
    const form = await rejected({ "members.1.seats": full });
    const before = form.get();
    const seen = vi.fn<() => void>();
    form.subscribe(seen);
    expect(() => form.run(() => {
      moveRow(form, 1, 0);
      expect(form.get().errors.members).toEqual([at(0)]);
      throw new Error("stop");
    })).toThrow("stop");
    expect(form.get()).toBe(before);
    expect(() => { form.field("members").setValue([b, b]); }).toThrow(/key/);
    expect(form.get()).toBe(before);
    form.field("members").setValue(before.values.members.slice(), { edited: false });
    form.field("members").setValue(form.get().values.members);
    expect(form.get().errors).toEqual(before.errors);
    seen.mockClear();
    form.run(() => {
      moveRow(form, 1, 0);
      moveRow(form, 0, 2);
    });
    expect(seen).toHaveBeenCalledOnce();
    expect(form.get().errors.members).toEqual([at(2)]);
    form.reset();
    expect(form.get().errors).toEqual({});
    moveRow(form, 1, 0);
    expect(form.get().errors).toEqual({});
  });

  it("stay beside the issues that timed checks replace, until the next rejection", async () => {
    let errors: Parameters<Context["reject"]>[0] = { "members.1.seats": full };
    const { config } = setup((_values, { reject }) => { reject(errors); });
    const { form } = mountDefinition(defineTimed(config), teamProps);
    await form.submit();
    const members = form.field("members");
    members.setValue([b, { ...a, seats: "x" }, c]);
    const issue = at(1, { message: "Not a number" });
    expect(form.get().issues.members).toEqual([issue]);
    expect(members.get().errors).toEqual([issue, at(0)]);
    form.field("members").setValue([{ ...a, seats: "x" }, b]);
    expect(members.get().errors).toEqual([at(0, { message: "Not a number" }), at(1)]);
    members.setValue([a, b]);
    expect(members.get().errors).toEqual([at(1)]);
    errors = { "members.0.seats": taken };
    expect((await form.submit()).status).toBe("rejected");
    expect(members.get().errors).toEqual([at(0, taken)]);
  });
});
