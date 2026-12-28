import { describe, expect, it, vi } from "vitest";
import { define } from "../define/define.js";
import { withFeatures, withHistory, withRebase } from "../define/feature-steps.js";
import { fieldTiming } from "../define/field-timing.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { withRowErrors } from "../define/with-row-errors.js";
import { rebaseRows } from "./rebase-rows.js";
import { withRows } from "../define/with-rows.js";
import { withReject } from "../define/with-submission.js";
import { withTimedValidation, withValidation } from "../define/with-validation.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { Row, RowList } from "../fields/rows.js";
import { mountDefinition, withPlan } from "../fixtures/mount.js";
import { validateWith } from "../validation/dependencies.js";
import { validateAsync } from "../validation/validate-async.js";
import { feature } from "./feature.js";
import { history } from "./history.js";
import { journal, type JournalTransaction, type OriginJournal } from "./journal.js";
import { rebase } from "./rebase.js";
import type { RebaseConflict, RebaseDecision } from "./rebase-plan.js";

type Resolve = (conflict: RebaseConflict) => RebaseDecision;

const keepDirty: Resolve = ({ dirty }) => (dirty ? "keep" : "take");
const take: Resolve = () => "take";
const keep: Resolve = () => "keep";
const never: Resolve = ({ path }) => { throw new Error(`Asked about ${path.join(".")}.`); };
const required = (value: string) => (value ? undefined : { message: "Required" });

const format = () => "formatted";
const messages = (errors: readonly { readonly message: string }[]) => errors.map(({ message }) => message);

interface Server {
  readonly name: string;
  readonly port: number;
  readonly address: { readonly street: string; readonly city: string };
  readonly note?: string | undefined;
  readonly format?: (() => string) | undefined;
}
const server: Server = { name: "a", port: 1, address: { street: "s", city: "c" } };

function plain(defaultValues: Server = server) {
  const { form, dispose } = mountDefinition(withPlan(define({ defaultValues, onSubmit: () => {} }), (plan, made, update) => pipe(plan, journal(), history(made), rebase(made, update))));
  const log: JournalTransaction[] = [];
  form.journal.subscribe((transaction) => log.push(transaction));
  return { form, dispose, log };
}

interface Member { id: number; email: string }
const member = (id: number, email = `m${id}`): Member => ({ id, email });
const [a, b, c, d] = [member(1), member(2), member(3), member(4)];
const start = [a, b, c];

const defineRows = pipe(define, withFields, withRows, withValidation, withReject, withRowErrors);

function team({ keyed = true, members = start }: { keyed?: boolean; members?: Member[] } = {}) {
  const row = { id: field(0), email: field("", validate(required)) };
  const { form, dispose } = mountDefinition(withFeatures(
    defineRows({
      fields: { title: field("", validate(required)), members: keyed ? each(row, { keyOf: ({ id }) => id }) : each(row) },
      defaultValues: { title: "Team", members },
      onSubmit: (_, { reject }) => { reject({ "members.0.email": { message: "Taken" }, "members.1.email": { message: "Taken" } }); },
    }),
    withHistory(),
    withRebase(rebaseRows),
  ));
  const rows = form.rows("members");
  const rowAt = (index: number): Row => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  return {
    form, dispose, rows, rowAt,
    ids: () => rows.get().rows.map(({ id }) => id).join(" "),
    server: (...next: Member[]) => ({ title: "Team", members: next }),
    /** The errors of the array as `path message`. */
    errors: () => (form.get().errors.members ?? []).map(({ path = [], message }) => `${path.join(".")} ${message}`),
  };
}

describe("a mounted form", () => {
  it("moves values, baseline and dirty in one commit and keeps the user's edits", () => {
    const { form } = plain();
    form.field("name").setValue("mine");
    form.field("address").setValue({ city: "mine" });
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    const incoming = { name: "server", port: 2, address: { street: "S", city: "C" } };
    expect(form.rebase(incoming, keepDirty)).toEqual({
      taken: [["port"], ["address", "street"]],
      kept: [["name"], ["address", "city"]],
    });
    const { values, baseline, dirty } = form.get();
    expect(values).toEqual({ name: "mine", port: 2, address: { street: "S", city: "mine" } });
    expect(baseline).toEqual(incoming);
    expect(dirty).toEqual({ name: true, address: true });
    expect(commits).toHaveBeenCalledTimes(1);
    form.reset();
    expect(form.get().values).toEqual(incoming);
  });

  it("makes a field clean when the copy caught up with it, and dirty when it moved away", () => {
    const { form } = plain();
    form.field("name").setValue("saved");
    form.rebase({ ...server, name: "saved" }, never);
    expect(form.get().dirty).toEqual({});
    form.rebase({ ...server, name: "other" }, keep);
    expect(form.get().dirty).toEqual({ name: true });
  });

  it("writes resolved values, functions, and keys that appear or go away", () => {
    const { form } = plain({ ...server, note: "n" });
    form.rebase({ ...server, name: "server", format }, ({ path }) => (path[0] === "name" ? { value: "both" } : "take"));
    const { values, baseline, dirty } = form.get();
    expect(values).toEqual({ ...server, name: "both", note: undefined, format });
    expect(values.format).toBe(format);
    expect(Object.keys(baseline)).not.toContain("note");
    expect(dirty).toEqual({ name: true });
  });

  it("shares a taken object instead of merging it", () => {
    const defaultValues: { owner: { id: number } | null } = { owner: null };
    const { form } = mountDefinition(withPlan(define({ defaultValues, onSubmit: () => {} }), (plan, made, update) => pipe(plan, rebase(made, update))));
    const owner = { id: 1 };
    form.rebase({ owner }, take);
    expect(form.get().values.owner).toBe(owner);
    expect(form.get().baseline.owner).toBe(owner);
  });

  it("commits nothing for an equal copy, so the undo steps stay", () => {
    const { form, log } = plain();
    form.field("name").setValue("mine");
    const before = form.get();
    expect(form.rebase({ ...server, address: { ...server.address } }, keepDirty)).toEqual({ taken: [], kept: [["name"]] });
    expect(form.get()).toBe(before);
    expect(log).toHaveLength(1);
    expect(form.history.undo()).toBe(true);
  });

  it("keeps the touched flags, and the errors of other fields", () => {
    const { form } = plain();
    const [name, port] = [form.field("name"), form.field("port")];
    for (const handle of [name, port]) {
      handle.setTouched();
      handle.setErrors({ message: "Taken" });
    }
    form.rebase({ ...server, name: "server" }, take);
    expect(name.get()).toEqual({ value: "server", dirty: false, touched: true, errors: [] });
    expect(port.get()).toMatchObject({ touched: true, errors: [{ message: "Taken" }] });
    port.setValue(5, { edited: false });
    form.rebase({ ...server, port: 9 }, ({ path }) => (path[0] === "port" ? "keep" : "take"));
    expect(port.get().errors).toEqual([{ message: "Taken" }]);
  });

  it("doesn't touch a pending submission", async () => {
    const onSubmit = vi.fn<(values: Server) => Promise<string>>(() => Promise.resolve("done"));
    const { form } = mountDefinition(withPlan(define({ defaultValues: server, onSubmit: (values) => onSubmit(values) }), (plan, made, update) => pipe(plan, rebase(made, update))));
    const attempt = form.submit();
    form.rebase({ ...server, name: "server" }, take);
    expect(await attempt).toMatchObject({ status: "succeeded", result: "done" });
    expect(onSubmit.mock.calls).toEqual([[server]]);
  });

  it("keeps two forms of one definition apart", () => {
    const [first, second] = [plain(), plain()];
    first.form.rebase({ ...server, name: "server" }, take);
    expect(second.form.get().values).toEqual(server);
  });
});

describe("rollback", () => {
  it("changes nothing when resolve throws or writes to the form", () => {
    const { form, log } = plain();
    form.field("name").setValue("mine");
    const before = form.get();
    const incoming = { ...server, port: 2, address: { street: "S", city: "c" } };
    const stop = new Error("stop");
    expect(() => form.rebase(incoming, ({ path }) => { if (path[0] === "address") throw stop; return "take"; })).toThrow(stop);
    expect(() => form.rebase(incoming, () => { form.field("name").setValue("late"); return "take"; })).toThrow("must not write");
    expect(form.get()).toBe(before);
    expect(log).toHaveLength(1);
  });

  it("goes with the run around it, and brings back the rows and the errors", () => {
    const { form, rows, ids, server: copy, errors } = team();
    form.field("members").setErrors([{ message: "First", path: ["members", 0, "email"] }]);
    const [before, list] = [form.get(), rows.get()];
    expect(() => form.run(() => {
      form.rebase(copy(d, a), take);
      expect(ids()).toMatch(/^k\d k0$/);
      expect(errors()).toEqual(["members.1.email First"]);
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(rows.get()).toBe(list);
    // The baseline's rows are the old ones too, or this would be one conflict.
    expect(form.rebase(copy(a, member(2, "new"), c), take).taken).toEqual([["members", "k1", "email"]]);
  });

  it("refuses a copy with two rows of one key", () => {
    const { form, server: copy } = team();
    const before = form.get();
    for (const resolve of [take, keep]) {
      expect(() => form.rebase({ ...copy(d, d), title: "New" }, resolve)).toThrow("Two rows have the key 4.");
    }
    expect(form.get()).toBe(before);
  });
});

describe("arrays", () => {
  it.each([["with keys", true], ["without keys", false]])("merge row by row while nobody moved a row, %s", (_, keyed) => {
    const { form, rows, rowAt, ids, server: copy } = team({ keyed });
    rows.set(rowAt(1), member(2, "mine"));
    const incoming = copy(member(1, "A"), member(2, "B"), c);
    expect(form.rebase(incoming, keepDirty)).toEqual({ taken: [["members", "k0", "email"]], kept: [["members", "k1", "email"]] });
    expect(form.get().values.members).toEqual([member(1, "A"), member(2, "mine"), c]);
    expect(form.get().dirty).toEqual({ members: true });
    expect(ids()).toBe("k0 k1 k2");
    // The next one compares with the baseline this one left.
    expect(form.rebase(copy(member(1, "A"), member(2, "mine"), c), never)).toEqual({ taken: [], kept: [] });
    expect(form.get().dirty).toEqual({});
  });

  it.each([["with keys", true], ["without keys", false]])("are one conflict after the user moved a row, also later, %s", (_, keyed) => {
    const { form, rows, rowAt, ids, server: copy } = team({ keyed });
    rows.move(rowAt(0), 2);
    for (const email of ["x", "y"]) {
      expect(form.rebase(copy(member(1, email), b, c), keepDirty)).toEqual({ taken: [], kept: [["members"]] });
    }
    expect(form.get().values.members).toEqual([b, c, a]);
    expect(ids()).toBe("k1 k2 k0");
  });

  it.each([["with keys", true], ["without keys", false]])("merge row by row again once a move is undone, %s", (_, keyed) => {
    const { form, rows, rowAt, server: copy } = team({ keyed });
    rows.move(rowAt(0), 2);
    form.history.undo();
    rows.set(rowAt(0), member(1, "mine"));
    form.rebase(copy(a, member(2, "theirs"), c), keepDirty);
    expect(rows.get().items).toEqual([member(1, "mine"), member(2, "theirs"), c]);
  });

  it("keep the rows of a taken array by key, and merge again after it", () => {
    const { form, rows, rowAt, ids, server: copy } = team();
    rows.remove(rowAt(0));
    form.rebase(copy(c, d, b), take);
    expect(ids()).toMatch(/^k2 k\d k1$/);
    expect(form.get().dirty).toEqual({});
    expect(form.rebase(copy(c, member(4, "new"), b), take).taken).toEqual([["members", rowAt(1).id, "email"]]);
  });

  it("merge again after taking back a copy equal to the baseline", () => {
    const { form, rows, rowAt, server: copy } = team({ keyed: false });
    rows.move(rowAt(0), 2);
    form.rebase(copy(...start.map((item) => ({ ...item }))), take);
    expect(form.get().dirty).toEqual({});
    expect(form.rebase(copy(member(1, "new"), b, c), take).taken).toEqual([["members", rowAt(0).id, "email"]]);
  });

  it("are one conflict without rows", () => {
    const { form } = mountDefinition(withPlan(define({ defaultValues: { members: start }, onSubmit: () => {} }), (plan, made, update) => pipe(plan, rebase(made, update))));
    expect(form.rebase({ members: [member(1, "new"), b, c] }, take).taken).toEqual([["members"]]);
  });
});

interface Partition { id: string; size: number; mount: string }
interface Disk { id: string; label: string; partitions: Partition[] }
const partition = (id: string, size = 1, mount = ""): Partition => ({ id, size, mount });
const disk = (id: string, label = id, ...partitions: Partition[]): Disk => ({ id, label, partitions });

const findRow = ({ items, rows }: RowList<{ id: string }>, id: string): Row => {
  const row = rows[items.findIndex((item) => item.id === id)];
  if (!row) throw new Error(`There is no row ${id}.`);
  return row;
};

function machine(disks: Disk[], nestedKeys = true) {
  const part = { id: field(""), size: field(0), mount: field("") };
  const byKey = { keyOf: ({ id }: { id: string }) => id };
  const { form } = mountDefinition(withFeatures(
    defineRows({
      fields: { disks: each({ id: field(""), label: field(""), partitions: nestedKeys ? each(part, byKey) : each(part) }, byKey) },
      defaultValues: { disks },
      onSubmit: () => {},
    }),
    withHistory(),
    withRebase(rebaseRows),
  ));
  const rows = form.rows("disks");
  const diskRow = (id: string) => findRow(rows.get(), id);
  const partitions = (id: string) => rows.rows(diskRow(id), "partitions");
  return { form, rows, diskRow, partitions, partRow: (id: string, name: string) => findRow(partitions(id).get(), name) };
}

describe("keyed rows that one side added or removed", () => {
  it("keep a local label next to a disk from the server, with the same rows", () => {
    const { form, rows, diskRow } = machine([disk("a"), disk("b")]);
    const [first, second] = [diskRow("a"), diskRow("b")];
    rows.field(first, "label").setValue("mine");
    rows.field(first, "label").setTouched();
    const incoming = { disks: [disk("n"), disk("a"), disk("b", "theirs")] };
    const result = form.rebase(incoming, keepDirty);
    expect(rows.get().items).toEqual([disk("n"), disk("a", "mine"), disk("b", "theirs")]);
    expect(rows.get().rows.slice(1)).toEqual([first, second]);
    expect([diskRow("a"), diskRow("b")]).toEqual([first, second]);
    // The path has the id that the new row got.
    expect(result).toEqual({ taken: [["disks", diskRow("n").id], ["disks", second.id, "label"]], kept: [["disks", first.id, "label"]] });
    expect(rows.field(first, "label").get()).toMatchObject({ dirty: true, touched: true });
    expect(rows.field(diskRow("n"), "label").get().dirty).toBe(false);
    expect(form.get().baseline).toEqual(incoming);
    expect(form.history.status.get()).toEqual({ canUndo: false, canRedo: false });
    // The next copy still lines up.
    expect(form.rebase({ disks: [disk("n", "N"), disk("a"), disk("b", "theirs")] }, keepDirty).taken).toEqual([["disks", diskRow("n").id, "label"]]);
    form.reset();
    expect(diskRow("a")).toBe(first);
  });

  it("undo only what came after the rebase, with its rows", () => {
    const { form, rows, diskRow } = machine([disk("a")]);
    form.rebase({ disks: [disk("n"), disk("a")] }, keepDirty);
    const before = rows.get();
    rows.remove(diskRow("n"));
    form.history.undo();
    expect(rows.get()).toBe(before);
    expect(form.history.undo()).toBe(false);
    expect(form.get().dirty).toEqual({});
  });

  it("give a row that is taken back its old identity", () => {
    const { form, rows, diskRow } = machine([disk("a"), disk("b")]);
    const row = diskRow("a");
    rows.remove(row);
    form.rebase({ disks: [disk("a", "A"), disk("b")] }, take);
    expect(diskRow("a")).toBe(row);
    expect(form.get().dirty).toEqual({});
  });

  it("put the errors at the new index, or drop those of a removed row", () => {
    const { form, rows, diskRow } = machine([disk("a"), disk("b"), disk("c", "c", partition("p"))]);
    const label = rows.field(diskRow("c"), "label");
    label.setErrors({ message: "handle" });
    form.field("disks").setErrors([
      ...form.field("disks").get().errors,
      { message: "gone", path: ["disks", 0, "label"] },
      { message: "stays", path: ["disks", 1, "label"] },
      { message: "inner", path: ["disks", 2, "partitions", 0, "size"] },
    ]);
    form.rebase({ disks: [disk("b"), disk("n"), disk("n2"), disk("c", "c", partition("q"), partition("p"))] }, take);
    expect(form.field("disks").get().errors.map(({ path = [], message }) => `${path.join(".")} ${message}`)).toEqual([
      "disks.3.label handle", "disks.0.label stays", "disks.3.partitions.1.size inner",
    ]);
    // The handle still owns its error.
    label.setErrors([]);
    expect(messages(form.field("disks").get().errors)).toEqual(["stays", "inner"]);
  });

  it("refuse a resolved row whose key another one has", () => {
    const { form } = machine([disk("a")]);
    const before = form.get();
    expect(() => form.rebase({ disks: [disk("a"), disk("n")] }, () => ({ value: disk("a") }))).toThrow('Two rows have the key "a".');
    expect(form.get()).toBe(before);
    expect(form.rebase({ disks: [disk("a"), disk("n")] }, () => ({ value: disk("m") })).taken).toHaveLength(1);
    expect(form.get().values.disks.map(({ id }) => id)).toEqual(["a", "m"]);
  });

  it("stay one conflict in the same place, which the resolver can merge", () => {
    const { form, rows } = machine([disk("a")]);
    rows.insert(1, disk("mine"));
    const incoming = { disks: [disk("a"), disk("theirs")] };
    const resolve = vi.fn<Resolve>(() => ({ value: [disk("a"), disk("theirs"), disk("mine")] }));
    form.rebase(incoming, resolve);
    expect(resolve.mock.calls).toEqual([[{ path: ["disks"], value: [disk("a"), disk("mine")], baseline: [disk("a")], incoming: incoming.disks, dirty: true }]]);
    expect(rows.get().items.map(({ id }) => id)).toEqual(["a", "theirs", "mine"]);
    // From here the two are apart.
    expect(form.rebase({ disks: [disk("a"), disk("theirs", "new")] }, keepDirty).kept).toHaveLength(1);
    expect(rows.get().items[1]).toEqual(disk("theirs", "new"));
  });
});

const twoDisks = () => [disk("a", "a", partition("p", 1), partition("q", 1)), disk("b", "b", partition("p"))];

describe("rows in rows", () => {
  it.each([["with keys", true], ["without keys", false]])("keep a local size next to a colleague's mount on another partition, %s", (_, keyed) => {
    const { form, partitions, partRow } = machine(twoDisks(), keyed);
    const [p, q] = [partRow("a", "p"), partRow("a", "q")];
    partitions("a").field(p, "size").setValue(5);
    const result = form.rebase({ disks: [disk("a", "a", partition("p", 1), partition("q", 1, "/srv")), disk("b", "b", partition("p"))] }, keepDirty);
    expect(partitions("a").get().items).toEqual([partition("p", 5), partition("q", 1, "/srv")]);
    expect(partitions("a").get().rows).toEqual([p, q]);
    const id = form.rows("disks").get().rows[0]?.id;
    expect(result).toEqual({ taken: [["disks", id, "partitions", q.id, "mount"]], kept: [["disks", id, "partitions", p.id, "size"]] });
  });

  it("merge one from the server into a disk that moved down", () => {
    const { form, rows, partitions, partRow } = machine(twoDisks());
    const [p, q] = [partRow("a", "p"), partRow("a", "q")];
    partitions("a").field(p, "size").setValue(5);
    const copy = (size: number) => ({ disks: [disk("n", "n", partition("p")), disk("a", "a", partition("p", 1), partition("new"), partition("q", size))] });
    form.rebase(copy(1), keepDirty);
    expect(rows.get().items).toEqual([disk("n", "n", partition("p")), disk("a", "a", partition("p", 5), partition("new"), partition("q", 1))]);
    expect([partRow("a", "p"), partRow("a", "q")]).toEqual([p, q]);
    expect(form.rebase(copy(9), keepDirty).taken).toEqual([["disks", rows.get().rows[1]?.id, "partitions", q.id, "size"]]);
  });

  it("still tell a changed key and a move after a kept rebase", () => {
    for (const edit of ["key", "move"] as const) {
      const { form, partitions, partRow } = machine(twoDisks());
      const p = partRow("a", "p");
      if (edit === "key") partitions("a").field(p, "id").setValue("x");
      else partitions("a").move(p, 1);
      for (const size of [2, 3]) {
        const { kept } = form.rebase({ disks: [disk("a", "a", partition("p", 1), partition("q", size), partition("n")), disk("b", "b", partition("p"))] }, keepDirty);
        expect(kept).toEqual([["disks", form.rows("disks").get().rows[0]?.id, "partitions"]]);
      }
    }
  });

  it("go back with the run around the rebase, so that the same copy merges again", () => {
    const { form, partitions } = machine(twoDisks());
    const incoming = { disks: [disk("a", "a", partition("p", 1), partition("q", 1), partition("n")), disk("b", "b", partition("p"))] };
    const [before, list] = [form.get(), partitions("a").get()];
    for (const resolve of [keepDirty, () => ({ value: [partition("z")] })]) {
      expect(() => form.run(() => {
        form.rebase(incoming, resolve);
        throw new Error("undo");
      })).toThrow("undo");
    }
    expect(form.get()).toBe(before);
    expect(partitions("a").get()).toBe(list);
    form.rebase(incoming, keepDirty);
    expect(partitions("a").get().rows.slice(0, 2)).toEqual(list.rows);
    expect(form.get().dirty).toEqual({});
    const next = { disks: [disk("a", "a", partition("p", 1), partition("q", 1), partition("n", 1, "/n")), disk("b", "b", partition("p"))] };
    expect(form.rebase(next, keepDirty).taken).toHaveLength(1);
    expect(form.get().values).toEqual(next);
  });

  it("refuse two with one key before anything changes", () => {
    const { form } = machine(twoDisks());
    const before = form.get();
    for (const disks of [[disk("a", "a", partition("p"), partition("p"))], [...twoDisks(), disk("n", "n", partition("p"), partition("p"))]]) {
      expect(() => form.rebase({ disks }, keep)).toThrow('Two rows have the key "p".');
    }
    expect(form.get()).toBe(before);
  });
});

describe("errors in rows", () => {
  it("go away with the taken value, and stay on the others", () => {
    const { form, server: copy, errors } = team();
    form.field("members").setErrors([
      { message: "email", path: ["members", 0, "email"] },
      { message: "id", path: ["members", 0, "id"] },
      { message: "row", path: ["members", 0] },
      { message: "other row", path: ["members", 1, "email"] },
      { message: "all" },
    ]);
    form.rebase(copy(member(1, "new"), b, c), take);
    expect(errors()).toEqual(["members.0.id id", "members.1.email other row"]);
  });

  it("include issues, which would otherwise wait for the next submit", async () => {
    const { form, server: copy, errors } = team({ members: [member(1, ""), member(2, ""), c] });
    await form.submit();
    expect(errors()).toEqual(["members.0.email Required", "members.1.email Required"]);
    form.rebase(copy(a, member(2, ""), c), take);
    expect(errors()).toEqual(["members.1.email Required"]);
    expect(form.get().issues).toEqual(form.get().errors);
  });

  it("include rejected ones, and the next successful submit still clears the rest", async () => {
    const { form, server: copy, errors } = team();
    expect(await form.submit()).toMatchObject({ status: "rejected" });
    expect(errors()).toEqual(["members.0.email Taken", "members.1.email Taken"]);
    form.rebase(copy(member(1, "new"), b, c), take);
    expect(errors()).toEqual(["members.1.email Taken"]);
  });

  it("all go away with a taken array", () => {
    const { form, server: copy, errors } = team();
    form.field("members").setErrors([{ message: "First", path: ["members", 1, "email"] }]);
    form.rebase(copy(b, a), take);
    expect(errors()).toEqual([]);
  });
});

it("leaves a kept rejection to the next successful submit", async () => {
  let refuse = true;
  const { form } = mountDefinition(withFeatures(
    defineRows({
      fields: { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: start },
      onSubmit: (_, { reject }) => { if (refuse) reject({ "members.0.email": { message: "Taken" }, "members.1.email": { message: "Taken" } }); },
    }),
    withRebase(rebaseRows),
  ));
  await form.submit();
  form.rebase({ members: [member(1, "new"), b, c] }, take);
  expect(form.get().errors.members).toHaveLength(1);
  refuse = false;
  expect(await form.submit()).toMatchObject({ status: "succeeded" });
  expect(form.get().errors).toEqual({});
});

function timed(on: "blur" | "input" = "blur") {
  const { form } = mountDefinition(withPlan(pipe(define, withFields, withTimedValidation(fieldTiming({ on })))({
    fields: {
      name: field("", validate(required)),
      other: field("", validate(required)),
      code: field("", validateAsync(async (value: string) => (value === "bad" ? { message: "Bad" } : undefined))),
    },
    defaultValues: { name: "a", other: "o", code: "ok" },
  }), (plan, made, update) => pipe(plan, rebase(made, update))));
  return form;
}

describe("timed checks", () => {
  const copy = { name: "a", other: "o", code: "ok" };

  it("check a taken value in the same commit, once the field had its first check", () => {
    const form = timed();
    form.field("name").handleBlur();
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    form.rebase({ ...copy, name: "", other: "" }, take);
    expect(messages(form.field("name").get().errors)).toEqual(["Required"]);
    expect(form.field("other").get().errors).toEqual([]);
    expect(commits).toHaveBeenCalledTimes(1);
    form.rebase(copy, take);
    expect(form.get().issues).toEqual({});
  });

  it("run a check that reads several taken fields once, on their final values", () => {
    const onFailure = vi.fn<() => void>();
    const seen: unknown[] = [];
    const total = (sum: number, { left, right }: { left: number; right: number }) => {
      seen.push([left, right, sum]);
      if (left + right !== sum) throw new Error("mixed");
      return sum > 9 ? { message: "Too much" } : undefined;
    };
    const { form } = mountDefinition(withPlan(pipe(define, withFields, withTimedValidation(fieldTiming({ onFailure })))({
      fields: { left: field(1), sum: field(3, validateWith(["left", "right"], total)), right: field(2), first: field("", validate(required)) },
      defaultValues: { first: "f" },
    }), (plan, made, update) => pipe(plan, journal(), rebase(made, update))));
    const log = vi.fn<(transaction: JournalTransaction) => void>();
    form.journal.subscribe(log);
    // Without its first check, it doesn't run at all.
    form.rebase({ left: 2, right: 3, sum: 5, first: "f" }, take);
    expect(seen).toEqual([]);
    form.field("sum").handleBlur();
    expect(seen.splice(0)).toEqual([[2, 3, 5]]);
    log.mockClear();

    form.rebase({ left: 10, right: 20, sum: 30, first: "" }, take);
    expect(seen.splice(0)).toEqual([[10, 20, 30]]);
    expect(messages(form.field("sum").get().errors)).toEqual(["Too much"]);
    expect(form.get().issues).toEqual({ sum: form.field("sum").get().errors });
    expect(log).toHaveBeenCalledTimes(1);

    const before = form.get();
    expect(() => form.run(() => {
      form.rebase({ left: 1, right: 1, sum: 2, first: "f" }, take);
      expect(form.get().issues).toEqual({});
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(seen.splice(0)).toEqual([[1, 1, 2]]);

    // Only what it reads changes, so its own field isn't among the taken ones.
    form.rebase({ left: 20, right: 10, sum: 30, first: "" }, take);
    expect(seen).toEqual([[20, 10, 30]]);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("follow taken rows, and keep the errors of the others in place", () => {
    const { form } = mountDefinition(withFeatures(
      pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({
        fields: { members: each({ id: field(0), email: field("", validate(required)) }, { keyOf: ({ id }) => id }), title: field("") },
        defaultValues: { members: [member(1, ""), b, member(3, "")] },
      }),
      withRebase(rebaseRows),
    ));
    const members = form.field("members");
    const paths = () => members.get().errors.map(({ path }) => path?.join("."));
    members.handleBlur();
    members.setErrors([{ message: "Taken", path: ["members", 1, "email"] }]);
    form.rebase({ members: [member(1, "new"), b, member(3, "")], title: "T" }, take);
    expect(paths()).toEqual(["members.2.email", "members.1.email"]);
    form.rebase({ members: [member(3, ""), member(1, "new")], title: "U" }, take);
    expect(paths()).toEqual(["members.0.email"]);
  });

  it("don't count a taken value as the user's first edit", () => {
    const form = timed("input");
    form.rebase({ ...copy, name: "" }, take);
    expect(form.get().issues).toEqual({});
    form.field("name").setValue(" ");
    form.rebase({ ...copy, name: "" }, take);
    expect(messages(form.field("name").get().errors)).toEqual(["Required"]);
  });

  it("run asynchronous checks on a taken value and leave a kept one alone", async () => {
    const form = timed();
    const code = form.field("code");
    code.handleBlur();
    await vi.waitFor(() => { expect(code.pending.get()).toBe(false); });
    form.rebase({ ...copy, code: "bad" }, keep);
    expect(code.pending.get()).toBe(false);
    form.rebase({ ...copy, code: "bad" }, take);
    expect(code.pending.get()).toBe(true);
    await vi.waitFor(() => { expect(messages(code.get().errors)).toEqual(["Bad"]); });
  });

  it("take back the check of a rebase that is rolled back", () => {
    const form = timed();
    form.field("name").handleBlur();
    const before = form.get();
    expect(() => form.run(() => {
      form.rebase({ ...copy, name: "" }, take);
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
  });
});

describe("the journal", () => {
  it("delivers one transaction with every part, and the steps of history go", () => {
    const { form, log } = plain();
    form.field("name").setValue("mine");
    form.rebase({ ...server, name: "server", port: 2 }, keepDirty);
    expect(log).toHaveLength(2);
    expect(log[1]?.patches.map(({ member: part, key, before, after }) => [part, key, before, after])).toEqual([
      ["values", "port", 1, 2],
      ["baseline", "name", "a", "server"],
      ["baseline", "port", 1, 2],
    ]);
    expect(log[1]?.before).toBe(log[0]?.after);
    expect(form.history.status.get()).toEqual({ canUndo: false, canRedo: false });
  });

  it("marks the rebase with the origin of a runAs around it", () => {
    const { form, log } = plain();
    const origin = {};
    form.journal.runAs(origin, () => form.rebase({ ...server, port: 2 }, take));
    form.rebase({ ...server, port: 3 }, take);
    expect(log.map((transaction) => transaction.origin)).toEqual([origin, undefined]);
  });

  it("can be another feature of that name, or none", () => {
    const listeners = new Set<Parameters<OriginJournal["subscribe"]>[0]>();
    const custom = feature({
      name: "journal",
      setup: (): OriginJournal => ({
        subscribe(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        runAs: (_origin, fn) => fn(),
      }),
    });
    const { form, dispose } = mountDefinition(withPlan(define({ defaultValues: server, onSubmit: () => {} }), (plan, made, update) => pipe(plan, custom(), history(made), rebase(made, update))));
    const { before, after } = { before: form.get(), after: { ...form.get(), values: { ...server, name: "mine" } } };
    const patches = [{ member: "values", key: "name", before: "a", after: "mine" }] as const;
    for (const listener of listeners) listener({ before, after, patches });
    expect(form.history.status.get().canUndo).toBe(true);
    form.rebase({ ...server, port: 2 }, take);
    expect(form.get().values.port).toBe(2);
    // Only the custom journal feeds history, and it didn't report the rebase.
    expect(form.history.status.get().canUndo).toBe(true);
    dispose();
    expect(listeners.size).toBe(0);
  });
});

describe("teardown", () => {
  it("makes a late copy do nothing", () => {
    const { form, dispose, log } = plain();
    dispose();
    const before = form.get();
    expect(form.rebase({ ...server, name: "late" }, never)).toEqual({ taken: [], kept: [] });
    expect(form.get()).toBe(before);
    expect(log).toEqual([]);
  });

  it("lets go of the form when a later setup throws, and on dispose", () => {
    const releases: { released: number; hooked: number } = { released: 0, hooked: 0 };
    const mount = (fails: boolean) => {
      const broken = feature({ name: "broken", setup: () => { if (fails) throw new Error("setup"); } });
      return mountDefinition(withPlan(
        defineRows({ fields: { members: each({ id: field(0) }, { keyOf: ({ id }) => id }) }, defaultValues: { members: [{ id: 1 }] } }),
        (plan, made, update) => {
          const counted: typeof made = {
            ...made,
            beforeWrite(hook) {
              releases.hooked++;
              const release = made.beforeWrite(hook);
              return () => {
                releases.released++;
                release();
              };
            },
          };
          return pipe(plan, rebase(counted, update, rebaseRows), broken());
        },
      ));
    };
    expect(() => mount(true)).toThrow("setup");
    expect(releases).toEqual({ released: 2, hooked: 2 });
    const { dispose } = mount(false);
    expect(releases).toEqual({ released: 2, hooked: 4 });
    dispose();
    expect(releases).toEqual({ released: 4, hooked: 4 });
  });
});
