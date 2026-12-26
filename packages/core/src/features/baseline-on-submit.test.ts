import { afterEach, describe, expect, it, vi } from "vitest";
import { defineForm, type Definition } from "../define/definition.js";
import { fieldRows } from "../define/field-rows.js";
import { fieldTiming } from "../define/field-timing.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { type SubmissionContext, withReject, withSubmission } from "../define/with-submission.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { Row } from "../fields/rows.js";
import { saveHooks } from "../internal/save-hooks.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { quietSaves } from "../submission/quiet-saves.js";
import { autosave } from "./autosave.js";
import { baselineOnSubmit } from "./baseline-on-submit.js";
import { type Connection, connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import { history } from "./history.js";
import { type AnyPatch, journal, type OriginJournal } from "./journal.js";
import { persist } from "./persist.js";
import { rebase } from "./rebase.js";
import type { RebaseConflict } from "./rebase-plan.js";

interface Values {
  name: string;
  email: string;
}
const ada: Values = { name: "ada", email: "ada@example.com" };

interface Save<T> {
  readonly values: T;
  readonly resolve: () => void;
  readonly fail: (error: unknown) => void;
}

/** An `onSubmit` that waits for the test, and the calls it got. */
function slow<T>() {
  const saves: Save<T>[] = [];
  return {
    onSubmit: (values: T) => new Promise<void>((resolve, fail) => { saves.push({ values, resolve, fail }); }),
    save: (index: number) => {
      const found = saves[index];
      if (!found) throw new Error(`Save ${index} hasn't started.`);
      return found;
    },
  };
}

/** Lets promises settle, with fake timers too. */
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function setup(engine: SubmissionEngine = createSubmissionEngine) {
  const { onSubmit, save } = slow<Values>();
  const { form, dispose } = mountForm({
    definition: defineForm({ defaultValues: ada, onSubmit }),
    engine,
    features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
  });
  return { form, dispose, save, name: form.field("name"), email: form.field("email") };
}

afterEach(() => { vi.useRealTimers(); });

describe("a successful submission", () => {
  it("makes the form clean, and later resets go to what it sent", async () => {
    const { form, save, name } = setup();
    name.setValue("grace");
    name.setTouched();
    const { values } = form.get();
    const done = form.submit();
    await settle();
    expect(form.get().dirty).toEqual({ name: true });
    save(0).resolve();
    expect((await done).status).toBe("succeeded");
    expect(form.get()).toMatchObject({ dirty: {}, touched: { name: true } });
    expect(form.get().values).toBe(values);
    expect(form.get().baseline).toBe(values);
    name.setValue("other");
    form.reset();
    expect(form.get().values).toEqual({ ...ada, name: "grace" });
    form.reset({ to: "initial" });
    expect(form.get().values).toEqual(ada);
  });

  it("keeps newer edits, which are dirty until the sent text is back", async () => {
    const { form, save, name, email } = setup();
    name.setValue("grace");
    email.setValue("grace@example.com");
    const done = form.submit();
    await settle();
    name.setValue("grace h");
    save(0).resolve();
    await done;
    expect(form.get().values).toEqual({ name: "grace h", email: "grace@example.com" });
    expect(form.get().dirty).toEqual({ name: true });
    name.setValue("grace");
    expect(form.get().dirty).toEqual({});
  });

  it("makes a field dirty that went back to the old baseline meanwhile", async () => {
    const { form, save, name } = setup();
    name.setValue("grace");
    const done = form.submit();
    await settle();
    name.setValue("ada");
    expect(form.get().dirty).toEqual({});
    save(0).resolve();
    await done;
    expect(form.get().values.name).toBe("ada");
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("commits nothing when the form was clean", async () => {
    const { form, save } = setup();
    const before = form.get();
    const done = form.submit();
    await settle();
    save(0).resolve();
    await done;
    expect(form.get()).toBe(before);
  });

  it("doesn't take what a joined submit would have sent", async () => {
    const { form, save, name, email } = setup();
    name.setValue("grace");
    const first = form.submit();
    await settle();
    email.setValue("grace@example.com");
    expect(form.submit()).toBe(first);
    save(0).resolve();
    await first;
    expect(form.get().dirty).toEqual({ email: true });
  });
});

describe("the sent values", () => {
  it("have what a status listener writes before they are read", async () => {
    const { form, save, name, email } = setup();
    form.status.subscribe(() => {
      if (form.status.get().status === "submitting") email.setValue("late@example.com");
    });
    name.setValue("grace");
    const done = form.submit();
    await settle();
    expect(save(0).values).toEqual({ name: "grace", email: "late@example.com" });
    save(0).resolve();
    await done;
    expect(form.get().dirty).toEqual({});
  });

  it("don't have an edit made while an asynchronous check ran", async () => {
    const seen: Values[] = [];
    let pass: (() => void) | undefined;
    const { form } = mountForm({
      definition: defineForm({ defaultValues: ada, onSubmit: (values: Values) => { seen.push(values); } }),
      engine: createSubmissionEngine,
      validate: async (_, { input }) => {
        await new Promise<void>((resolve) => { pass = resolve; });
        return { input, output: input };
      },
      features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
    });
    form.field("name").setValue("grace");
    const done = form.submit();
    form.field("name").setValue("newer");
    pass?.();
    await done;
    expect(seen).toEqual([{ ...ada, name: "grace" }]);
    expect(form.get().baseline.name).toBe("grace");
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("are the input that validate gives, not the output", async () => {
    const definition: Definition<{ name: string }, { upper: string }, undefined, void> = {
      resolve: () => ({ defaultValues: { name: " ada " }, props: undefined, onSubmit: () => {} }),
    };
    const { form } = mountForm({
      definition,
      engine: createSubmissionEngine,
      validate: (_, { input }) => {
        const trimmed = { name: input.name.trim() };
        return { input: trimmed, output: { upper: trimmed.name.toUpperCase() } };
      },
      features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
    });
    await form.submit();
    expect(form.get()).toMatchObject({ values: { name: " ada " }, baseline: { name: "ada" }, dirty: { name: true } });
  });
});

describe("any other outcome", () => {
  type Context = SubmissionContext<Values, undefined, undefined>;
  it.each<[string, (values: Values, context: Context) => void | Promise<void>, string]>([
    ["invalid", () => {}, ""],
    ["rejected", (_, { reject }) => { reject({ email: { message: "Taken" } }); }, "new"],
    ["failed", () => Promise.reject(new Error("down")), "new"],
  ])("leaves the baseline alone when %s", async (status, onSubmit, email) => {
    const { form } = mountForm({
      definition: pipe(defineForm, withReject)({ defaultValues: ada, onSubmit }),
      engine: createSubmissionEngine,
      validate: (made) => made.get().values.email !== "",
      features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
    });
    form.field("email").setValue(email);
    expect((await form.submit()).status).toBe(status);
    expect(form.get().baseline).toBe(ada);
    expect(form.get().dirty).toEqual({ email: true });
  });

  it("leaves it alone when a reset cancels the save, even if that succeeds later", async () => {
    const { form, save, name } = setup();
    name.setValue("grace");
    const done = form.submit();
    await settle();
    form.reset();
    save(0).resolve();
    expect((await done).status).toBe("cancelled");
    await settle();
    expect(form.get()).toMatchObject({ values: ada, baseline: ada, dirty: {} });
    name.setValue("grace");
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("takes only the last of several attempts with latestWins, whichever finishes first", async () => {
    const { form, save, name } = setup(latestWins(createSubmissionEngine));
    name.setValue("one");
    const first = form.submit();
    await settle();
    name.setValue("two");
    const second = form.submit();
    await settle();
    name.setValue("three");
    save(1).resolve();
    await second;
    save(0).resolve();
    expect((await first).status).toBe("cancelled");
    await settle();
    expect(form.get().baseline.name).toBe("two");
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("takes the next success after a failure", async () => {
    const { form, save, name } = setup();
    name.setValue("one");
    const first = form.submit();
    await settle();
    save(0).fail(new Error("down"));
    expect((await first).status).toBe("failed");
    name.setValue("two");
    const second = form.submit();
    await settle();
    save(1).resolve();
    await second;
    expect(form.get().baseline.name).toBe("two");
  });
});

describe("listeners", () => {
  it("of the status and of the form see the success and the new baseline together", async () => {
    const { form, save, name } = setup();
    const seen: string[] = [];
    const note = (who: string) => () => { seen.push(`${who} ${form.status.get().status} ${Object.keys(form.get().dirty).join()}`); };
    name.setValue("grace");
    form.subscribe(note("form"));
    form.status.subscribe(note("status"));
    const done = form.submit();
    await settle();
    save(0).resolve();
    await done;
    expect(seen).toEqual(["status submitting name", "form succeeded ", "status succeeded "]);
  });

  it("can submit again on the new baseline, and that one's status and values count", async () => {
    const { form, save, name } = setup();
    name.setValue("one");
    const first = form.submit();
    await settle();
    const stop = form.subscribe(() => {
      stop();
      name.setValue("two");
      void form.submit();
    });
    save(0).resolve();
    await first;
    expect(form.get().baseline.name).toBe("one");
    expect(form.status.get().status).toBe("submitting");
    await settle();
    save(1).resolve();
    await settle();
    expect(form.status.get().status).toBe("succeeded");
    expect(form.get().baseline.name).toBe("two");
    expect(form.get().dirty).toEqual({});
  });

  it("can't stop the status or the baseline by a throw", async () => {
    const { form, save, name } = setup();
    name.setValue("one");
    const done = form.submit();
    await settle();
    form.subscribe(() => { throw new Error("listener"); });
    save(0).resolve();
    expect((await done).status).toBe("succeeded");
    expect(form.status.get().status).toBe("succeeded");
    expect(form.get().dirty).toEqual({});
  });
});

interface SaveArguments {
  auto: boolean;
}
const wait = 100;

/** A form that saves itself. `order` is which of the two features comes first. */
function setupAutosave(order: "autosave first" | "baseline first", engine: SubmissionEngine = createSubmissionEngine) {
  vi.useFakeTimers();
  const { onSubmit, save } = slow<Values>();
  const { form, dispose } = mountForm({
    definition: pipe(defineForm, withSubmission<SaveArguments>())({ defaultValues: ada, onSubmit }),
    engine: quietSaves(engine, ({ auto }: SaveArguments) => auto),
    features: (plan, made, update) => {
      const base = pipe(plan, journal(), connection(), history(made));
      const saving = autosave(made, () => made.submit({ auto: true }), wait);
      return order === "autosave first" ? pipe(base, saving, baselineOnSubmit(made, update)) : pipe(base, baselineOnSubmit(made, update), saving);
    },
  });
  form.connection.connect();
  return { form, dispose, save, name: form.field("name") };
}

describe.each(["autosave first", "baseline first"] as const)("with quiet saves, %s", (order) => {
  it("makes the form clean after a quiet save, whose status stays hidden", async () => {
    const { form, save, name } = setupAutosave(order);
    name.setValue("one");
    await vi.advanceTimersByTimeAsync(wait);
    expect(form.get().dirty).toEqual({ name: true });
    save(0).resolve();
    await settle();
    expect(form.get().dirty).toEqual({});
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(form.autosave.status.get()).toEqual({ status: "saved" });
    // The new baseline isn't an edit, so nothing else goes out.
    expect(vi.getTimerCount()).toBe(0);
    expect(form.history.undo()).toBe(true);
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("saves an edit made during a save next, and is clean after both", async () => {
    const { form, save, name } = setupAutosave(order);
    name.setValue("one");
    const flushed = form.autosave.flush();
    await settle();
    name.setValue("two");
    save(0).resolve();
    expect(await flushed).toBe(true);
    expect(form.get()).toMatchObject({ values: { name: "two" }, baseline: { name: "one" }, dirty: { name: true } });
    expect(form.autosave.unsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(wait);
    expect(save(1).values.name).toBe("two");
    save(1).resolve();
    await settle();
    expect(form.get().dirty).toEqual({});
    expect(form.autosave.unsaved()).toBe(false);
  });

  it("counts a visible submission for both, also one that joined a quiet save", async () => {
    const { form, save, name } = setupAutosave(order);
    name.setValue("one");
    const visible = form.submit({ auto: false });
    await settle();
    save(0).resolve();
    await visible;
    expect([form.get().dirty, form.autosave.unsaved()]).toEqual([{}, false]);
    name.setValue("two");
    const quiet = form.autosave.flush();
    await settle();
    const joined = form.submit({ auto: false });
    save(1).resolve();
    expect([await quiet, (await joined).status]).toEqual([true, "succeeded"]);
    expect(form.status.get().status).toBe("succeeded");
    expect([form.get().dirty, form.autosave.unsaved()]).toEqual([{}, false]);
  });

  it("keeps the baseline and tries again after a failed quiet save", async () => {
    const { form, save, name } = setupAutosave(order);
    name.setValue("one");
    const flushed = form.autosave.flush();
    await settle();
    save(0).fail(new Error("down"));
    expect(await flushed).toBe(false);
    await settle();
    expect(form.get().baseline).toBe(ada);
    expect(form.autosave.status.get().status).toBe("failed");
    const again = form.autosave.flush();
    await settle();
    save(1).resolve();
    expect(await again).toBe(true);
    expect(form.get().dirty).toEqual({});
  });

  it("leaves autosave its own record after a reset, which is saved like an edit", async () => {
    const { form, save, name } = setupAutosave(order);
    name.setValue("one");
    void form.autosave.flush();
    await settle();
    save(0).resolve();
    await settle();
    form.reset({ to: "initial" });
    expect([form.get().dirty, form.autosave.unsaved()]).toEqual([{}, true]);
    await vi.advanceTimersByTimeAsync(wait);
    expect(save(1).values).toEqual(ada);
  });

  it("follows a visible submission that replaced a quiet save", async () => {
    const { form, save, name } = setupAutosave(order, latestWins(createSubmissionEngine));
    name.setValue("one");
    void form.autosave.flush();
    await settle();
    name.setValue("two");
    const visible = form.submit({ auto: false });
    await settle();
    save(0).resolve();
    await settle();
    expect(form.get().baseline).toBe(ada);
    save(1).resolve();
    await visible;
    await settle();
    expect(form.get().baseline.name).toBe("two");
    expect([form.get().dirty, form.autosave.unsaved()]).toEqual([{}, false]);
  });
});

it("moves the baseline of a quiet save that listeners answer with a submission", async () => {
  const { onSubmit, save } = slow<Values>();
  const { form } = mountForm({
    definition: pipe(defineForm, withSubmission<SaveArguments>())({ defaultValues: ada, onSubmit }),
    engine: quietSaves(createSubmissionEngine, ({ auto }: SaveArguments) => auto),
    features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
  });
  form.field("name").setValue("one");
  void form.submit({ auto: true });
  await settle();
  const stop = form.subscribe(() => {
    stop();
    void form.submit({ auto: false });
  });
  save(0).resolve();
  await settle();
  expect(form.get().dirty).toEqual({});
  expect(form.status.get().status).toBe("submitting");
  save(1).resolve();
  await settle();
  expect(form.status.get().status).toBe("succeeded");
});

interface Member {
  id: number;
  email: string;
}
const member = (id: number, email = `m${id}`): Member => ({ id, email });
const required = (value: string) => (value ? undefined : { message: "Required" });

describe.each([["with keys", true], ["without keys", false]])("rows %s", (_, keyed) => {
  function setupRows() {
    const { onSubmit, save } = slow<{ title: string; members: Member[] }>();
    const row = { id: field(0), email: field("", validate(required)) };
    const { form } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: { title: field(""), members: keyed ? each(row, { keyOf: ({ id }) => id }) : each(row) },
        defaultValues: { title: "Team", members: [member(1), member(2), member(3)] },
        onSubmit: (values) => onSubmit(values),
      }),
      engine: createSubmissionEngine,
      rows: fieldRows(),
      features: (plan, made, update) => pipe(plan, journal(), history(made), rebase(made, update), baselineOnSubmit(made, update)),
    });
    const rows = form.rows("members");
    const rowAt = (index: number): Row => {
      const found = rows.get().rows[index];
      if (!found) throw new Error(`There is no row ${index}.`);
      return found;
    };
    const saveWhile = async (during: () => void) => {
      const done = form.submit();
      await settle();
      during();
      save(0).resolve();
      expect((await done).status).toBe("succeeded");
    };
    return {
      form, rows, rowAt, saveWhile,
      ids: () => rows.get().items.map(({ id }) => id),
      /** The paths that a rebase onto `members` asks about. */
      asks: (...members: Member[]) => {
        const paths: string[] = [];
        form.rebase({ title: "Team", members }, ({ path }: RebaseConflict) => {
          paths.push(path.join("."));
          return "keep";
        });
        return paths;
      },
    };
  }

  it("stay the same objects through edits, moves and additions during the save", async () => {
    const { form, rows, rowAt, saveWhile, ids } = setupRows();
    const [first, second, third] = [rowAt(0), rowAt(1), rowAt(2)];
    let after: readonly Row[] = [];
    await saveWhile(() => {
      rows.move(first, 2);
      rows.insert(0, member(4));
      rows.set(second, member(2, "edited"));
      after = rows.get().rows;
    });
    expect(rows.get().rows).toBe(after);
    expect(after.slice(1)).toEqual([second, third, first]);
    expect(ids()).toEqual([4, 2, 3, 1]);
    expect(form.get().dirty).toEqual({ members: true });
    form.reset();
    expect(ids()).toEqual([1, 2, 3]);
  });

  it("of the baseline are those of the sent items, so a rebase merges row by row after a saved move", async () => {
    const { form, rows, rowAt, saveWhile, asks } = setupRows();
    const [first, second] = [rowAt(0), rowAt(1)];
    rows.move(first, 2);
    await saveWhile(() => { rows.set(second, member(2, "mine")); });
    // The server's copy has the saved order and its own email in another row.
    expect(asks(member(2, "theirs"), member(3), member(1))).toEqual([`members.${second.id}.email`]);
    expect(form.get().values.members[0]).toEqual(member(2, "mine"));
  });

  it("tell a move made during the save from the sent order", async () => {
    const { rows, rowAt, saveWhile, asks } = setupRows();
    rows.move(rowAt(0), 2);
    // Back to the first order, which is now the unsaved one.
    await saveWhile(() => { rows.move(rowAt(2), 0); });
    expect(asks(member(2, "theirs"), member(3), member(1))).toEqual(["members"]);
  });

  it("come back in place when a saved move is undone", async () => {
    const { form, rows, rowAt, saveWhile } = setupRows();
    const before = rows.get().rows;
    rows.move(rowAt(0), 2);
    await saveWhile(() => {});
    expect(form.get().dirty).toEqual({});
    expect(form.history.undo()).toBe(true);
    expect(rows.get().rows).toEqual(before);
    expect(rows.get().rows.every((row, index) => row === before[index])).toBe(true);
    expect(form.get().dirty).toEqual({ members: true });
    expect(form.history.redo()).toBe(true);
    expect(form.get().dirty).toEqual({});
  });
});

function setupHistory() {
  const { onSubmit, save } = slow<Values>();
  const { form } = mountForm({
    definition: defineForm({ defaultValues: ada, onSubmit }),
    engine: createSubmissionEngine,
    features: (plan, made, update) => pipe(plan, journal(), history(made), rebase(made, update), baselineOnSubmit(made, update)),
  });
  return { form, save, name: form.field("name"), ...form.history };
}

describe("history", () => {
  it("keeps its steps across a save, those made during it included, and gets no step for it", async () => {
    const { form, save, name, undo, redo, status } = setupHistory();
    name.setValue("one");
    name.setValue("two");
    name.setValue("undone");
    undo();
    const done = form.submit();
    await settle();
    save(0).resolve();
    await done;
    expect(status.get()).toEqual({ canUndo: true, canRedo: true });
    expect([redo(), undo(), undo(), undo(), undo()]).toEqual([true, true, true, true, false]);
    expect(form.get().values).toEqual(ada);
    expect(form.get().dirty).toEqual({ name: true });
    redo();
    redo();
    expect(form.get().dirty).toEqual({});
  });

  it("still forgets them on a rebase or a reset after the save", async () => {
    const { form, save, name, undo } = setupHistory();
    name.setValue("one");
    const done = form.submit();
    await settle();
    save(0).resolve();
    await done;
    form.rebase({ name: "one", email: "server" }, () => "take");
    expect([undo(), form.get().dirty]).toEqual([false, {}]);
    name.setValue("two");
    form.reset();
    expect(undo()).toBe(false);
  });
});

it("makes a restored draft clean once it is submitted, and leaves the draft stored", async () => {
  vi.useFakeTimers();
  let draft: string | null = JSON.stringify({ ...ada, name: "draft" });
  const setItem = vi.fn<(key: string, value: string) => void>((_key, value) => { draft = value; });
  const storage = { getItem: () => draft, setItem, removeItem: () => { draft = null; } };
  const { form } = mountForm({
    definition: defineForm({ defaultValues: ada, onSubmit: () => {} }),
    engine: createSubmissionEngine,
    features: (plan, made, update) =>
      pipe(plan, journal(), connection(), history(made), persist(made, { key: "form", storage }), baselineOnSubmit(made, update)),
  });
  form.connection.connect();
  expect(form.get().dirty).toEqual({ name: true });
  form.field("email").setValue("new");
  await vi.runAllTimersAsync();
  setItem.mockClear();
  await form.submit();
  await vi.runAllTimersAsync();
  expect(form.get()).toMatchObject({ values: { name: "draft", email: "new" }, dirty: {} });
  expect(setItem).not.toHaveBeenCalled();
  expect(draft).toBe(JSON.stringify({ name: "draft", email: "new" }));
  expect([form.history.undo(), form.history.undo()]).toEqual([true, false]);
  expect(form.get().dirty).toEqual({ email: true });
});

it("lets a rebase bring in what the server made of the values", async () => {
  const { form } = mountForm({
    definition: defineForm({ defaultValues: ada, onSubmit: (values: Values) => ({ ...values, email: values.email.toLowerCase() }) }),
    engine: createSubmissionEngine,
    features: (plan, made, update) => pipe(plan, rebase(made, update), baselineOnSubmit(made, update)),
  });
  form.field("email").setValue("GRACE@example.com");
  const saved = await form.submit();
  if (saved.status !== "succeeded") throw new Error("not saved");
  form.rebase(saved.result, () => "take");
  expect(form.get()).toMatchObject({ values: { email: "grace@example.com" }, dirty: {} });
});

it("checks no field when the baseline moves, and leaves issues of newer edits", async () => {
  const check = vi.fn<typeof required>(required);
  const { onSubmit, save } = slow<{ name: string }>();
  const { form } = mountFields({
    definition: pipe(defineForm, withFields, withOutput)({ fields: { name: field("ada", validate(check)) }, onSubmit: (values) => onSubmit(values) }),
    engine: createSubmissionEngine,
    timing: fieldTiming(),
    features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
  });
  form.field("name").setValue("grace");
  const done = form.submit();
  await settle();
  form.field("name").setValue("");
  const calls = check.mock.calls.length;
  const { errors } = form.get();
  expect(errors.name).toHaveLength(1);
  save(0).resolve();
  await done;
  expect(check).toHaveBeenCalledTimes(calls);
  expect(form.get().errors).toBe(errors);
  expect(form.get()).toMatchObject({ baseline: { name: "grace" }, dirty: { name: true } });
});

it("clears a rejection's errors together with the next success", async () => {
  let taken = true;
  const { form } = mountForm({
    definition: pipe(defineForm, withReject)({
      defaultValues: ada,
      onSubmit: (_: Values, { reject }: SubmissionContext<Values, undefined, undefined>) => { if (taken) reject({ email: { message: "Taken" } }); },
    }),
    engine: createSubmissionEngine,
    features: (plan, made, update) => pipe(plan, baselineOnSubmit(made, update)),
  });
  form.field("name").setValue("grace");
  await form.submit();
  expect(form.get().errors).toEqual({ email: [{ message: "Taken" }] });
  taken = false;
  await form.submit();
  expect(form.get()).toMatchObject({ errors: {}, dirty: {} });
});

describe("the features around it", () => {
  it("can be others with the names of journal and connection", async () => {
    vi.useFakeTimers();
    const { onSubmit, save } = slow<Values>();
    const { form } = mountForm({
      definition: pipe(defineForm, withSubmission<SaveArguments>())({ defaultValues: ada, onSubmit }),
      engine: quietSaves(createSubmissionEngine, ({ auto }: SaveArguments) => auto),
      features: (plan, made, update) => {
        const ownJournal = feature({
          name: "journal",
          setup: (): OriginJournal => ({
            subscribe: (listener) =>
              made.subscribe((after, before) => {
                const values = (["name", "email"] as const).flatMap((key): AnyPatch[] =>
                  after.values[key] === before.values[key] ? [] : [{ member: "values", key, before: before.values[key], after: after.values[key] }]);
                listener({ before, after, patches: values });
              }),
            runAs: (_origin, fn) => made.run(fn),
          }),
        });
        const ownConnection = feature({ name: "connection", setup: (): Pick<Connection, "add"> => ({ add: (start) => start() }) });
        return pipe(plan, ownJournal(), ownConnection(), history(made), baselineOnSubmit(made, update), autosave(made, () => made.submit({ auto: true }), wait));
      },
    });
    form.field("name").setValue("one");
    await vi.advanceTimersByTimeAsync(wait);
    save(0).resolve();
    await settle();
    expect(form.get().dirty).toEqual({});
    expect(form.autosave.unsaved()).toBe(false);
    expect(form.history.undo()).toBe(true);
  });

  it("can require it by name, and another feature can take that name", async () => {
    const saved = vi.fn<() => void>();
    const own = feature({ name: "baselineOnSubmit", setup: () => saved });
    const after = feature({
      name: "after",
      requires: ["baselineOnSubmit"],
      setup: ({ form: needed }: FeatureContext<{ baselineOnSubmit: () => void }>) => needed.baselineOnSubmit,
    });
    const { form } = mountForm({
      definition: defineForm({ defaultValues: ada, onSubmit: () => {} }),
      engine: createSubmissionEngine,
      features: (plan) => pipe(plan, own(), after()),
    });
    form.field("name").setValue("one");
    await form.submit();
    expect([form.baselineOnSubmit, form.after]).toEqual([saved, saved]);
    expect(form.get().dirty).toEqual({ name: true });
  });
});

describe("teardown", () => {
  it("cancels the save and lets go of the form", async () => {
    const { form, dispose, save, name } = setup();
    name.setValue("one");
    const done = form.submit();
    await settle();
    expect(saveHooks.has(form.get)).toBe(true);
    dispose();
    expect(saveHooks.has(form.get)).toBe(false);
    save(0).resolve();
    expect((await done).status).toBe("cancelled");
    expect(form.get().baseline).toBe(ada);
  });

  it("lets go of the form when a later setup throws, and keeps two forms apart", async () => {
    let get: object = {};
    const broken = feature({ name: "broken", setup: () => { throw new Error("setup"); } });
    expect(() =>
      mountForm({
        definition: defineForm({ defaultValues: ada, onSubmit: () => {} }),
        engine: createSubmissionEngine,
        features: (plan, made, update) => {
          ({ get } = made);
          return pipe(plan, baselineOnSubmit(made, update), broken());
        },
      }),
    ).toThrow("setup");
    expect(saveHooks.has(get)).toBe(false);

    const [one, two] = [setup(), setup()];
    one.name.setValue("one");
    two.name.setValue("two");
    const done = one.form.submit();
    await settle();
    one.save(0).resolve();
    await done;
    expect([one.form.get().dirty, two.form.get().dirty]).toEqual([{}, { name: true }]);
  });
});
