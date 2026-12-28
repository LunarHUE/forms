import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Row } from "../../fields/rows.js";
import { type Disk, type Machine, mountMachineEditor, type MachineEditorOptions, type SaveErrors, type SaveMachine } from "../fixtures/machine-editor.js";

const wait = 100;
const disk = (id: string, size = "10"): Disk => ({ id, label: `disk ${id}`, size });
const machine: Machine = {
  name: "web-1",
  network: { hostname: "web-1.local", address: "10.0.0.1" },
  disks: [disk("a"), disk("b"), disk("c")],
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Lets promises settle without moving the clock. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const pass = (ms = wait) => vi.advanceTimersByTimeAsync(ms);

interface Request {
  readonly sent: Parameters<SaveMachine>[0];
  readonly options: Parameters<SaveMachine>[1];
  readonly store: () => void;
  readonly refuse: (errors: SaveErrors) => void;
  readonly fail: (error: Error) => void;
}

/** A connected editor whose server waits for the test. */
function setup(options: MachineEditorOptions = {}, start: Machine = machine) {
  const requests: Request[] = [];
  const editor = mountMachineEditor(
    {
      machine: start,
      save: (sent, context) =>
        new Promise((resolve, reject) => {
          requests.push({ sent, options: context, store: () => { resolve(undefined); }, refuse: resolve, fail: reject });
        }),
    },
    { wait, ...options },
  );
  const { form } = editor;
  editor.connect();
  const disks = form.rows("disks");
  const row = (id: string): Row => {
    const { items, rows } = disks.get();
    const found = rows[items.findIndex((item) => item.id === id)];
    if (!found) throw new Error(`There is no disk ${id}.`);
    return found;
  };
  return {
    ...editor,
    disks,
    row,
    requests,
    request: (index: number) => {
      const found = requests[index];
      if (!found) throw new Error(`Request ${index} hasn't started.`);
      return found;
    },
    /** Edits one disk as its inputs do. */
    edit(this: void, id: string, change: Partial<Disk>) {
      const { items } = disks.get();
      const item = items.find((other) => other.id === id);
      if (item) disks.set(row(id), { ...item, ...change });
    },
    ids: () => disks.get().items.map(({ id }) => id).join(" "),
    /** What a header shows: whether something differs from the baseline, and whether something isn't stored. */
    state: () => ({ dirty: Object.keys(machine).filter((key) => key in form.get().dirty), unsaved: form.autosave.unsaved(), autosave: form.autosave.status.get().status }),
    /** The errors of the disks as `path message`. */
    diskErrors: () => form.field("disks").get().errors.map(({ path = [], message }) => `${path.join(".")} ${message}`),
  };
}

/** The ids and sizes a request sent. */
const sizes = ({ sent }: Request) => sent.disks.map(({ id, size }) => [id, size]);

describe("editing rows during a quiet save", () => {
  it("keeps the rows and the edits, and saves the newer ones once that save is over", async () => {
    const { form, disks, row, requests, request, edit, ids, state } = setup();
    const [a, b, c] = [row("a"), row("b"), row("c")];
    edit("b", { size: "20" });
    await pass();
    expect(sizes(request(0))).toEqual([["a", 10], ["b", 20], ["c", 10]]);
    expect(request(0).options.auto).toBe(true);

    edit("b", { size: "25" });
    disks.move(b, 0);
    disks.remove(c);
    disks.insert(2, disk("d", "40"));
    const d = row("d");
    await pass(wait * 3);
    expect(requests).toHaveLength(1);
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "saving" });

    request(0).store();
    await settle();
    expect(ids()).toBe("b a d");
    expect(disks.get().rows).toEqual([b, a, d]);
    expect(disks.get().rows[0]).toBe(b);
    // Their delay ran out during that save, so they don't wait for another.
    expect(requests).toHaveLength(2);
    expect(sizes(request(1))).toEqual([["b", 25], ["a", 10], ["d", 40]]);
    request(1).store();
    await pass(wait * 3);
    expect(requests).toHaveLength(2);
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });
    expect(form.status.get()).toEqual({ status: "idle" });
  });

  it("puts a refusal on the row where it is by then, through undo and redo", async () => {
    const { form, disks, row, request, requests, edit, state, diskErrors } = setup();
    edit("b", { size: "9000" });
    await pass();
    disks.move(row("b"), 2);
    request(0).refuse({ "disks.1.size": { message: "Too large" } });
    await settle();
    expect(diskErrors()).toEqual(["disks.2.size Too large"]);
    expect(form.status.get()).toEqual({ status: "idle" });

    form.history.undo();
    expect(diskErrors()).toEqual(["disks.1.size Too large"]);
    form.history.redo();
    expect(diskErrors()).toEqual(["disks.2.size Too large"]);

    // The move was an edit since the refused save, so it goes out by itself.
    await pass();
    expect(requests).toHaveLength(2);
    request(1).refuse({ "disks.2.size": { message: "Too large" } });
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "refused" });
    edit("b", { size: "90" });
    expect(diskErrors()).toEqual([]);
    await pass();
    request(2).store();
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });
  });
});

describe("undo and redo", () => {
  it("go past a save, and what they change is saved again", async () => {
    const { form, disks, row, requests, request, edit, ids, state } = setup();
    const [a, b, c] = [row("a"), row("b"), row("c")];
    edit("a", { size: "20" });
    disks.remove(b);
    await pass();
    request(0).store();
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });

    expect(form.history.undo()).toBe(true);
    expect(ids()).toBe("a b c");
    // All of them have the rows from before, the removed disk too.
    expect(row("a")).toBe(a);
    expect(row("c")).toBe(c);
    expect(row("b")).toBe(b);
    await pass();
    expect(sizes(request(1))).toEqual([["a", 20], ["b", 10], ["c", 10]]);

    // During that save, back to the published machine and forward again.
    expect(form.history.undo()).toBe(true);
    expect(state()).toEqual({ dirty: [], unsaved: true, autosave: "saving" });
    expect(form.history.redo()).toBe(true);
    request(1).store();
    await pass();
    // What it sent is what the form has, so nothing is left to save.
    expect(requests).toHaveLength(2);
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });

    expect(form.history.redo()).toBe(true);
    expect(ids()).toBe("a c");
    expect(form.history.redo()).toBe(false);
    await pass();
    expect(sizes(request(2))).toEqual([["a", 20], ["c", 10]]);
  });

  it("clear and bring back the issues of a row", async () => {
    const { form, requests, edit, state, diskErrors } = setup();
    edit("c", { size: "big" });
    await pass();
    // Autosave validates before it sends, so the server hears nothing.
    expect(requests).toEqual([]);
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "refused" });
    expect(diskErrors()).toEqual(["disks.2.size Enter a size"]);
    form.history.undo();
    expect(diskErrors()).toEqual([]);
    form.history.redo();
    expect(diskErrors()).toEqual(["disks.2.size Enter a size"]);
    form.history.undo();
    await pass();
    expect(requests).toEqual([]);
    expect(state()).toMatchObject({ dirty: [], unsaved: false });
  });
});

describe("a server copy that arrives", () => {
  const theirs: Machine = {
    name: "web-1b",
    network: { hostname: "web-1.local", address: "10.0.0.9" },
    disks: [disk("a"), disk("b"), disk("c", "30")],
  };

  it("during a save merges row by row, and the merged machine is saved after it", async () => {
    const { form, row, receive, requests, request, edit, state } = setup();
    const rows = [row("a"), row("b"), row("c")];
    edit("a", { size: "20" });
    form.field("network").setValue({ hostname: "mine.local", address: "10.0.0.1" });
    await pass();
    const commits = vi.fn<() => void>();
    form.subscribe(commits);
    expect(receive(theirs)).toEqual({
      taken: [["name"], ["network", "address"], ["disks", rows[2]?.id, "size"]],
      kept: [["network", "hostname"], ["disks", rows[0]?.id, "size"]],
    });
    expect(commits).toHaveBeenCalledTimes(1);
    const merged = {
      name: "web-1b",
      network: { hostname: "mine.local", address: "10.0.0.9" },
      disks: [disk("a", "20"), disk("b"), disk("c", "30")],
    };
    expect(form.get().values).toEqual(merged);
    expect(form.get().baseline).toEqual(theirs);
    expect(form.rows("disks").get().rows).toEqual(rows);
    // Undoing would bring back values from before the copy.
    expect(form.history.status.get()).toEqual({ canUndo: false, canRedo: false });

    // The save didn't have the server's news, so the store may have lost them.
    request(0).store();
    await settle();
    expect(state()).toEqual({ dirty: ["network", "disks"], unsaved: true, autosave: "pending" });
    await pass();
    expect(requests).toHaveLength(2);
    expect(request(1).sent).toEqual({
      ...merged,
      disks: [{ ...disk("a"), size: 20 }, { ...disk("b"), size: 10 }, { ...disk("c"), size: 30 }],
    });
    request(1).store();
    await settle();
    expect(state()).toEqual({ dirty: ["network", "disks"], unsaved: false, autosave: "saved" });
  });

  it("isn't sent back when nothing was edited, and later edits undo to it", async () => {
    const { form, receive, requests, edit, state } = setup();
    receive(theirs);
    await pass(wait * 3);
    expect(requests).toEqual([]);
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
    edit("c", { size: "35" });
    form.history.undo();
    expect(form.get().values).toEqual(theirs);
    expect(form.history.undo()).toBe(false);
  });

  it("keeps the user's order as a whole, and the refusals in it", async () => {
    const { form, disks, row, receive, request, state, ids, diskErrors } = setup();
    disks.move(row("c"), 0);
    await pass();
    request(0).refuse({ "disks.0.size": { message: "Too large" } });
    await settle();
    expect(receive(theirs).kept).toEqual([["disks"]]);
    expect(ids()).toBe("c a b");
    expect(diskErrors()).toEqual(["disks.0.size Too large"]);
    expect(form.get().values.name).toBe("web-1b");
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "pending" });
  });
});

describe("saved and dirty", () => {
  it("are apart while dirty means unpublished", async () => {
    const { form, edit, publish, request, state } = setup();
    edit("a", { size: "20" });
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "pending" });
    await pass();
    request(0).store();
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });
    // The published values again, but the server has a draft with others.
    form.history.undo();
    expect(state()).toEqual({ dirty: [], unsaved: true, autosave: "pending" });
    form.history.redo();

    const published = publish();
    await settle();
    expect(request(1).options.auto).toBe(false);
    edit("b", { size: "30" });
    form.field("name").setValue("web-2");
    form.field("name").setValue("web-1");
    request(1).store();
    expect((await published).status).toBe("succeeded");
    expect(form.get().baseline.disks).toEqual([disk("a", "20"), disk("b"), disk("c")]);
    expect(form.get().values.disks[1]?.size).toBe("30");
    expect(state()).toMatchObject({ dirty: ["disks"], unsaved: true });
    await pass();
    request(2).store();
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });
  });

  it("move together when the baseline is what was saved, and undo still works", async () => {
    const { form, edit, request, state } = setup({ baseline: "saved" });
    edit("a", { size: "20" });
    await pass();
    edit("b", { size: "30" });
    request(0).store();
    await settle();
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "pending" });
    form.history.undo();
    expect(state()).toMatchObject({ dirty: [], unsaved: false });
    form.history.undo();
    expect(state()).toMatchObject({ dirty: ["disks"], unsaved: true });
    await pass();
    expect(sizes(request(1))).toEqual([["a", 10], ["b", 10], ["c", 10]]);
    request(1).store();
    await settle();
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
  });

  it("merges a server copy row by row after a saved move", async () => {
    const { disks, row, receive, request, ids, state } = setup({ baseline: "saved" });
    disks.move(row("c"), 0);
    await pass();
    request(0).store();
    await settle();
    expect(state().dirty).toEqual([]);
    const { id } = row("a");
    expect(receive({ ...machine, disks: [disk("c"), disk("a", "50"), disk("b")] })).toEqual({ taken: [["disks", id, "size"]], kept: [] });
    expect(ids()).toBe("c a b");
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
  });
});

describe("a save that fails", () => {
  it.each(["published", "saved"] as const)("keeps the edits, their steps and the baseline of the last %s machine", async (baseline) => {
    const { form, edit, requests, request, state } = setup({ baseline });
    edit("a", { size: "20" });
    await pass();
    const offline = new Error("offline");
    request(0).fail(offline);
    await pass(wait * 5);
    expect(requests).toHaveLength(1);
    expect(form.autosave.status.get()).toEqual({ status: "failed", error: offline });
    expect(form.status.get()).toEqual({ status: "idle" });
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "failed" });
    expect(form.get().baseline).toEqual(machine);

    // The server may have stored it before the connection broke, so even the old values go out.
    form.history.undo();
    expect(state()).toEqual({ dirty: [], unsaved: true, autosave: "pending" });
    const flushed = form.autosave.flush();
    await settle();
    request(1).store();
    expect(await flushed).toBe(true);
    await settle();
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
    expect(form.history.redo()).toBe(true);
    expect(form.get().values.disks[0]?.size).toBe("20");
  });

  it("while publishing shows in the form's status, and the next publish clears it", async () => {
    const { form, edit, publish, request, state } = setup();
    edit("a", { size: "20" });
    const failed = publish();
    await settle();
    request(0).fail(new Error("offline"));
    expect((await failed).status).toBe("failed");
    expect(form.status.get().status).toBe("failed");
    await settle();
    expect(state()).toMatchObject({ dirty: ["disks"], unsaved: true, autosave: "failed" });
    const published = publish();
    await settle();
    request(1).store();
    await published;
    await settle();
    expect(form.status.get().status).toBe("succeeded");
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
  });
});

describe("the lifecycle", () => {
  it("publishes in place of a draft save on its way, whose late answer changes nothing", async () => {
    const { form, edit, publish, requests, request, state } = setup();
    edit("a", { size: "20" });
    await pass();
    edit("a", { size: "30" });
    const published = publish();
    await settle();
    expect(request(0).options.signal.aborted).toBe(true);
    expect(requests).toHaveLength(2);
    request(1).store();
    await published;
    request(0).refuse({ "disks.0.size": { message: "Late" } });
    await pass(wait * 3);
    expect(requests).toHaveLength(2);
    expect(form.get().errors).toEqual({});
    expect(state()).toEqual({ dirty: [], unsaved: false, autosave: "saved" });
  });

  it("saves nothing while the page is hidden, and goes on when it is back", async () => {
    const { form, connect, disconnect, edit, requests, request, state } = setup();
    edit("a", { size: "20" });
    await pass();
    edit("b", { size: "30" });
    disconnect();
    // It also cancels the save on its way, so both edits go out later.
    expect(request(0).options.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    request(0).store();
    await pass(wait * 3);
    expect(requests).toHaveLength(1);
    expect(state()).toEqual({ dirty: ["disks"], unsaved: true, autosave: "pending" });
    connect();
    await pass();
    expect(sizes(request(1))).toEqual([["a", 20], ["b", 30], ["c", 10]]);
    expect(form.history.undo()).toBe(true);
  });

  it.each(["published", "saved"] as const)("ends on dispose with a save on its way and an edit waiting, with the %s baseline", async (baseline) => {
    const { form, connect, dispose, receive, edit, requests, request } = setup({ baseline });
    edit("a", { size: "20" });
    await pass();
    edit("b", { size: "30" });
    const flushed = form.autosave.flush();
    dispose();
    expect(await flushed).toBe(false);
    expect(request(0).options.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    const left = form.get();
    request(0).store();
    expect(receive({ ...machine, name: "late" })).toEqual({ taken: [], kept: [] });
    expect(form.history.undo()).toBe(false);
    connect();
    form.field("name").setValue("after");
    await pass(wait * 3);
    expect(form.get().baseline).toBe(left.baseline);
    expect(form.rows("disks").get().items).toBe(left.values.disks);
    expect(requests).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps two editors of one machine apart", async () => {
    const [one, other] = [setup(), setup()];
    one.edit("a", { size: "20" });
    await pass();
    one.dispose();
    other.edit("b", { size: "30" });
    await pass();
    expect(sizes(other.request(0))).toEqual([["a", 10], ["b", 30], ["c", 10]]);
    other.request(0).store();
    await settle();
    expect(other.state()).toEqual({ dirty: ["disks"], unsaved: false, autosave: "saved" });
  });
});
