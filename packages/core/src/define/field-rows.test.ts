import { describe, expect, it, vi } from "vitest";
import { validateAsync } from "../validation/validate-async.js";
import { fieldTiming } from "./field-timing.js";
import { feature } from "../features/feature.js";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { Row } from "../fields/rows.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { WriteOptions } from "../handle.js";
import type { FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { createSubmissionEngine } from "../submission/engine.js";
import { createAsyncChecks } from "../validation/async.js";
import { defineForm } from "./definition.js";
import { fieldRows, type FieldRowsOptions, type FieldRowsSource } from "./field-rows.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { mountFields, withOutput, type FieldsetError } from "./with-output.js";

declare function setTimeout(run: () => void, ms: number): unknown;

interface Member {
  id: number;
  email: string;
  phones: { number: string }[];
}

const engine = createSubmissionEngine;
const define = pipe(defineForm, withFields, withOutput);
const required = (value: string) => (value ? undefined : { message: "Required" });
const member = (id: number, email = `m${id}`, ...phones: string[]): Member => ({ id, email, phones: phones.map((number) => ({ number })) });
const [a, b, c] = [member(1), member(2, ""), member(3, "", "5", "")];
const duplicate = /Two rows have the key 1\b/;
const undo = () => { throw new Error("undo"); };

const row = { id: field(0), email: field("", validate(required)), phones: each({ number: field("", validate(required)) }) };
const few = validate((rows: readonly unknown[]) => (rows.length > 2 ? { message: "At most 2" } : undefined));

function mount(members: Member[] = [a, b, c], { keyed = true, ...options }: FieldRowsOptions & { keyed?: boolean } = {}) {
  const onSubmit = vi.fn<(values: unknown) => void>();
  const declared = keyed ? each(row, { keyOf: ({ id }) => id }) : each(row);
  let state: Pick<FormState<Record<string, unknown>, FieldsetError>, "get" | "update"> | undefined;
  const source: FieldRowsSource = (fields) => {
    const connection = fieldRows(options)(fields);
    return {
      ...connection,
      wrapState(given) {
        const wrapped = connection.wrapState(given);
        state = wrapped;
        return wrapped;
      },
    };
  };
  const mounted = mountFields({
    definition: define({
      fields: { title: field("", validate(required)), members: field(declared, few), tags: each({ name: field("", validate(required)) }) },
      defaultValues: { members },
      onSubmit: (values) => { onSubmit(values); },
    }),
    engine,
    rows: source,
  });
  const { form } = mounted;
  const rows = form.rows("members");
  const at = (index: number): Row => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  return {
    ...mounted,
    members,
    rows,
    at,
    onSubmit,
    /** What validation writes issues to. The form itself has no way to. */
    state: () => {
      if (!state) throw new Error("There is no state.");
      return state;
    },
    ids: () => form.get().values.members.map(({ id }) => id),
    rowIds: () => rows.get().rows.map(({ id }) => id),
    /** The errors of the array as `path message`, after a check that both records agree. */
    shown: () => {
      const { issues, errors } = form.get();
      const list = errors.members ?? [];
      expect(list.slice(0, issues.members?.length ?? 0)).toEqual(issues.members ?? []);
      return list.map((error) => `${("path" in error && Array.isArray(error.path) ? error.path : []).join(".")} ${error.message}`);
    },
  };
}

const invalid = ["members At most 2", "members.1.email Required", "members.2.email Required", "members.2.phones.1.number Required"];

describe("mounting", () => {
  it("adds rows for each top-level array and leaves the rest of the form as it was", async () => {
    const { form, rows, rowIds, onSubmit } = mount([a]);
    expect(form.rows("members")).toBe(rows);
    expect(rows.get().items).toBe(form.get().values.members);
    expect(rowIds()).toEqual(["k0"]);
    expect(form.rows("tags").get()).toEqual({ items: [], rows: [] });
    form.field("title").setValue("Team");
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(onSubmit.mock.calls).toEqual([[{ title: "Team", members: [a], tags: [] }]]);
  });

  it("throws on duplicate keys in the starting values", () => {
    const onStale = vi.fn<() => void>();
    expect(() => mount([a, b, member(1)], { onStale })).toThrow(duplicate);
    expect(onStale).not.toHaveBeenCalled();
    expect(() => mount([a, a], { keyed: false })).not.toThrow();
  });

  it("has no rows without the option", () => {
    const { form } = mountFields({ definition: define({ fields: { members: each(row, { keyOf: ({ id }) => id }) } }), engine });
    expect(form).not.toHaveProperty("rows");
    expect(() => { form.field("members").setValue([a, a]); }).not.toThrow();
  });

  it("keeps two forms from one source and definition apart", () => {
    const definition = define({ fields: { members: each(row, { keyOf: ({ id }) => id }) }, defaultValues: { members: [a, b] } });
    const source = fieldRows();
    const [one, two] = [mountFields({ definition, engine, rows: source }), mountFields({ definition, engine, rows: source })];
    const [first] = one.form.rows("members").get().rows;
    if (first) one.form.rows("members").remove(first);
    one.dispose();
    expect(one.form.get().values.members).toEqual([b]);
    expect(two.form.rows("members").get().items).toEqual([a, b]);
  });
});

describe("row operations", () => {
  it("write the form in one commit each and keep the rows", () => {
    const { form, rows, at, ids, rowIds } = mount();
    const heard = vi.fn<() => void>();
    form.field("members").subscribe(heard);
    const first = at(0);
    rows.move(first, 2);
    rows.insert(0, member(4));
    rows.set(first, member(1, "new"));
    rows.remove(at(1));
    expect([ids(), rowIds()]).toEqual([[4, 3, 1], ["k3", "k2", "k0"]]);
    rows.replace([member(1), member(5), member(4)]);
    expect([ids(), rowIds()]).toEqual([[1, 5, 4], ["k0", "k4", "k3"]]);
    expect(heard).toHaveBeenCalledTimes(5);
    expect(form.field("members").get().dirty).toBe(true);
  });

  it("follow writes through the field's handle", () => {
    const { form, rowIds } = mount();
    form.field("members").setValue([c, a]);
    expect(rowIds()).toEqual(["k2", "k0"]);
    form.field("members").setValue([c, a, member(4)]);
    expect(rowIds()).toEqual(["k2", "k0", "k3"]);
  });

  const writes: readonly (readonly [string, (made: ReturnType<typeof mount>) => void])[] = [
    ["insert", ({ rows }) => { rows.insert(0, member(1)); }],
    ["set", ({ rows, at }) => { rows.set(at(1), member(1)); }],
    ["replace", ({ rows }) => { rows.replace([a, a]); }],
    ["setValue", ({ form }) => { form.field("members").setValue([a, member(1)]); }],
    ["reset", ({ form }) => { form.reset({ values: { title: "", members: [a, a], tags: [] } }); }],
  ];
  it.each(writes)("refuse a duplicate key from %s before anything changes", async (_name, write) => {
    const onStale = vi.fn<() => void>();
    const made = mount(undefined, { onStale });
    await made.form.submit();
    const before = [made.form.get(), made.rows.get()];
    const heard = vi.fn<() => void>();
    made.form.subscribe(heard);
    expect(() => { write(made); }).toThrow(duplicate);
    expect(made.form.get()).toBe(before[0]);
    expect(made.rows.get()).toBe(before[1]);
    expect(heard).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });
});

describe("issues", () => {
  it("move with their rows, nested paths included, in the commit of the move", async () => {
    const { form, rows, at, shown } = mount();
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(shown()).toEqual(invalid);
    const seen: string[][] = [];
    form.subscribe(() => { seen.push(shown()); });
    rows.move(at(2), 0);
    const moved = ["members At most 2", "members.2.email Required", "members.0.email Required", "members.0.phones.1.number Required"];
    expect(seen).toEqual([moved]);
    expect(form.get().issues.title).toEqual([{ message: "Required", path: ["title"] }]);
  });

  it("go away with a removed row, and the ones after it move up", async () => {
    const { form, rows, at, shown } = mount();
    await form.submit();
    rows.remove(at(1));
    expect(shown()).toEqual(["members At most 2", "members.1.email Required", "members.1.phones.1.number Required"]);
    rows.remove(at(1));
    expect(shown()).toEqual(["members At most 2"]);
  });

  it("make room for an inserted row and stay with an edited one", async () => {
    const { form, rows, at, shown } = mount([b]);
    await form.submit();
    rows.insert(0, a);
    rows.set(at(1), member(2, "fixed"));
    expect(shown()).toEqual(["members.1.email Required"]);
    form.field("title").setValue("Team");
    expect(await form.submit()).toMatchObject({ status: "succeeded" });
    expect(shown()).toEqual([]);
  });

  it("follow a replaced array by key, and not to a new row at the same index", async () => {
    const { form, shown } = mount();
    await form.submit();
    form.field("members").setValue([c, member(4), a]);
    expect(shown()).toEqual(["members At most 2", "members.0.email Required", "members.0.phones.1.number Required"]);
  });

  it("stay by index without keys, unless an operation names the row", async () => {
    const { form, rows, at, shown } = mount([a, b], { keyed: false });
    await form.submit();
    form.field("members").setValue([b, a]);
    expect(shown()).toEqual(["members.1.email Required"]);
    rows.move(at(1), 0);
    expect(shown()).toEqual(["members.0.email Required"]);
    form.field("members").setValue([]);
    expect(shown()).toEqual([]);
  });

  it("leave the other arrays' issues alone", async () => {
    const { form, rows, at } = mount();
    form.rows("tags").insert(0, { name: "" });
    await form.submit();
    rows.remove(at(0));
    expect(form.get().errors.tags).toEqual([{ message: "Required", path: ["tags", 0, "name"] }]);
  });

  it("take the user errors of a write that isn't an edit along", async () => {
    const { form, shown } = mount([a, b]);
    await form.submit();
    const errors = [
      { message: "Taken", path: ["members", 0, "email"] },
      { message: "Elsewhere", path: ["title", 0] },
      { message: "Plain" },
    ];
    form.field("members").setErrors(errors);
    form.field("members").setValue([b, a], { edited: false });
    expect(shown()).toEqual(["members.0.email Required", "members.1.email Taken", "title.0 Elsewhere", " Plain"]);
    form.field("members").setValue([a, b]);
    expect(shown()).toEqual(["members.1.email Required"]);
  });
});

describe("transactions and reset", () => {
  it("put back the rows and the issues of a run that throws", async () => {
    const { form, rows, at, shown, rowIds } = mount();
    await form.submit();
    const before = form.get();
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    expect(() => form.run(() => {
      rows.move(at(2), 0);
      rows.remove(at(1));
      expect(shown()).toContain("members.1.email Required");
      undo();
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(rowIds()).toEqual(["k0", "k1", "k2"]);
    expect(shown()).toEqual(invalid);
    expect(heard).not.toHaveBeenCalled();
    rows.move(at(2), 0);
    expect(shown()[2]).toBe("members.0.email Required");
  });

  it("undo only a nested run, and make several operations one commit", async () => {
    const { form, rows, at, shown } = mount();
    await form.submit();
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    form.run(() => {
      rows.remove(at(0));
      expect(() => form.run(() => {
        rows.move(at(1), 0);
        undo();
      })).toThrow("undo");
      rows.move(at(0), 1);
    });
    expect(shown()).toEqual(["members At most 2", "members.1.email Required", "members.0.email Required", "members.0.phones.1.number Required"]);
    expect(heard).toHaveBeenCalledOnce();
  });

  it("reset the values and issues and keep the rows that are still there", async () => {
    const { form, rows, at, ids, rowIds, shown } = mount();
    await form.submit();
    rows.move(at(2), 0);
    rows.remove(at(1));
    form.reset();
    expect([ids(), rowIds(), shown()]).toEqual([[1, 2, 3], ["k0", "k1", "k2"], []]);
    expect(form.get().dirty).toEqual({});
    form.reset({ values: { title: "", members: [c], tags: [] } });
    expect(rowIds()).toEqual(["k2"]);
  });
});

/** A submitted form that can put back the array it holds now. */
async function submitted(...args: Parameters<typeof mount>) {
  const made = mount(...args);
  await made.form.submit();
  const start = made.form.get();
  return { ...made, start, restore: (options?: WriteOptions) => { made.form.field("members").setValue(made.members, options); } };
}

describe("going back to the starting array inside a run", () => {
  it.each([true, false])("keeps rows and issues, and wakes nobody (keyOf: %s)", async (keyed) => {
    const onStale = vi.fn<() => void>();
    const { form, rows, at, start, restore, shown, rowIds } = await submitted(undefined, { keyed, onStale });
    const heard = vi.fn<() => void>();
    form.subscribe(heard);
    form.run(() => {
      rows.remove(at(1));
      expect(shown()).toEqual(["members At most 2", "members.1.email Required", "members.1.phones.1.number Required"]);
      restore();
      expect(shown()).toEqual(invalid);
    });
    expect(form.get()).toEqual(start);
    expect(form.get().issues).toBe(start.issues);
    expect(rowIds()).toEqual(["k0", "k1", "k2"]);
    expect(heard).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });

  it("works through several changes, edits and an empty array", async () => {
    const { form, rows, at, restore, shown } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      rows.set(at(1), member(3, "edited"));
      rows.move(at(1), 0);
      rows.insert(0, member(4));
      form.field("title").setValue("Team");
      rows.replace([]);
      expect(shown()).toEqual(["members At most 2"]);
      restore();
    });
    expect(shown()).toEqual(invalid);
  });

  it("works more than once in a run, and again after a commit", async () => {
    const { form, rows, at, restore, shown } = await submitted();
    form.run(() => {
      for (const index of [1, 2, 1]) {
        rows.remove(at(index));
        restore();
        expect(shown()).toEqual(invalid);
      }
    });
    rows.remove(at(0));
    const left = shown();
    const items = rows.get().items;
    form.run(() => {
      rows.remove(at(0));
      rows.replace(items);
    });
    expect(shown()).toEqual(left);
  });

  it("survives a nested run that throws, whichever half it undoes", async () => {
    const { form, rows, at, restore, shown } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      const removed = shown();
      expect(() => form.run(() => {
        restore();
        undo();
      })).toThrow("undo");
      expect(shown()).toEqual(removed);
      expect(() => form.run(() => {
        rows.remove(at(1));
        undo();
      })).toThrow("undo");
      expect(shown()).toEqual(removed);
      restore();
    });
    expect(shown()).toEqual(invalid);
  });

  it("starts over after a run that throws", async () => {
    const { form, rows, at, restore, start, shown } = await submitted();
    expect(() => form.run(() => {
      rows.remove(at(1));
      restore();
      rows.remove(at(2));
      undo();
    })).toThrow("undo");
    expect(form.get()).toBe(start);
    form.run(() => {
      rows.remove(at(1));
      restore();
    });
    expect(shown()).toEqual(invalid);
  });

  it("doesn't bring back the issues of a removal that was committed", async () => {
    const { form, rows, at, restore, shown, rowIds } = await submitted();
    rows.remove(at(1));
    restore();
    const gone = ["members At most 2", "members.2.email Required", "members.2.phones.1.number Required"];
    expect([rowIds(), shown()]).toEqual([["k0", "k1", "k2"], gone]);
    form.run(() => {
      rows.remove(at(0));
      restore();
    });
    expect(shown()).toEqual(gone);
  });

  it("doesn't bring back the issues of a removal when the array is only equal", async () => {
    const { form, rows, at, shown, rowIds } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      form.field("members").setValue([a, b, c]);
    });
    expect(rowIds()).toEqual(["k0", "k3", "k2"]);
    expect(shown()).toEqual(["members At most 2", "members.2.email Required", "members.2.phones.1.number Required"]);
  });

  it("starts from the new commit when onStale writes", async () => {
    let write: (() => void) | undefined;
    const { form, rows, at, shown } = await submitted(undefined, {
      onStale: () => {
        const once = write;
        write = undefined;
        once?.();
      },
    });
    write = () => {
      const items = rows.get().items;
      form.run(() => {
        rows.remove(at(1));
        rows.replace(items);
      });
    };
    rows.remove(at(0));
    expect(write).toBeUndefined();
    expect(shown()).toEqual(["members At most 2", "members.0.email Required", "members.1.email Required", "members.1.phones.1.number Required"]);
  });

  it("keeps issues that were changed in between, and their rows", async () => {
    const { form, state, rows, at, restore, shown } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      setIssues(state(), "members", [{ message: "New", path: ["members", 1, "email"] }]);
      rows.move(at(1), 0);
      restore();
      expect(shown()).toEqual(["members.2.email New"]);
      // The new issues are now the ones to go back to.
      rows.remove(at(2));
      restore();
    });
    expect(shown()).toEqual(["members.2.email New"]);
  });

  it("doesn't bring back issues that were cleared before or after the removal", async () => {
    for (const early of [true, false]) {
      const { form, state, rows, at, restore, shown } = await submitted();
      form.run(() => {
        if (early) setIssues(state(), "members", []);
        rows.remove(at(1));
        if (!early) setIssues(state(), "members", []);
        restore();
      });
      expect(shown()).toEqual([]);
    }
  });

  it("forgets issues changed only in a nested run that throws", async () => {
    const { form, state, rows, at, restore, shown } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      expect(() => form.run(() => {
        setIssues(state(), "members", []);
        undo();
      })).toThrow("undo");
      restore();
    });
    expect(shown()).toEqual(invalid);
  });

  it("leaves user errors to the writes, as before", async () => {
    const taken = { message: "Taken", path: ["members", 0, "email"] };
    const { form, rows, at, restore, shown } = await submitted();
    form.field("members").setErrors([taken]);
    form.run(() => {
      rows.remove(at(1));
      restore();
    });
    expect(shown()).toEqual(invalid);
    form.field("members").setErrors([taken]);
    form.run(() => {
      form.field("members").setValue([c, a], { edited: false });
      restore({ edited: false });
    });
    expect(shown()).toEqual([...invalid, "members.0.email Taken"]);
    form.run(() => {
      rows.remove(at(1));
      form.field("members").setErrors([taken]);
      restore({ edited: false });
    });
    expect(shown()).toEqual([...invalid, "members.0.email Taken"]);
  });

  it("brings nothing back after a reset", async () => {
    const { form, rows, at, restore, start, shown } = await submitted();
    form.run(() => {
      rows.remove(at(1));
      restore();
    });
    form.reset();
    expect([form.get().issues, form.get().errors]).toEqual([{}, {}]);
    form.run(() => {
      rows.remove(at(1));
      restore();
    });
    expect(shown()).toEqual([]);
    rows.remove(at(1));
    form.reset();
    expect(form.get().values.members).toBe(start.values.members);
    expect(shown()).toEqual([]);
  });
});

/** A form whose submission waits for `settle`, with one row for each id. */
function pending() {
  let settle!: (result: StandardSchemaV1.Result<string>) => void;
  const slow: StandardSchemaV1<string, string> = {
    "~standard": { version: 1, vendor: "test", validate: (value) => value === "slow" ? new Promise((resolve) => { settle = resolve; }) : { value: "" } },
  };
  const lines = each({ id: field(0), name: schemaField(slow, "") }, { keyOf: ({ id }) => id });
  const mounted = mountFields({
    definition: define({ fields: { lines }, defaultValues: { lines: [{ id: 1, name: "slow" }, { id: 2, name: "" }] } }),
    engine,
    rows: fieldRows(),
  });
  return { ...mounted, rows: mounted.form.rows("lines"), refuse: () => { settle({ issues: [{ message: "Late" }] }); } };
}

describe("cancellation", () => {
  it("never puts a late issue on the row that took the index", async () => {
    const { form, rows, refuse } = pending();
    const attempt = form.submit();
    const [first] = rows.get().rows;
    if (first) rows.move(first, 1);
    refuse();
    expect(await attempt).toMatchObject({ status: "invalid" });
    expect(form.get().errors.lines ?? []).not.toContainEqual(expect.objectContaining({ path: ["lines", 0, "name"] }));
  });

  it("keeps the submission pending through a refused reset, and drops its issues after a reset or dispose", async () => {
    for (const stop of ["reset", "dispose"] as const) {
      const { form, dispose, refuse } = pending();
      const attempt = form.submit();
      expect(() => { form.reset({ values: { lines: [{ id: 1, name: "" }, { id: 1, name: "" }] } }); }).toThrow(duplicate);
      expect(form.status.get()).toEqual({ status: "submitting" });
      if (stop === "reset") form.reset();
      else dispose();
      expect(await attempt).toMatchObject({ status: "cancelled" });
      refuse();
      await new Promise<void>((done) => { setTimeout(done, 0); });
      expect(form.get().errors).toEqual({});
    }
  });

  it("cancels the check of a removed row on commit and leaves a moved one running", async () => {
    const checks = createAsyncChecks<Row>();
    const { form, rows, at } = mount(undefined, { onStale: checks.cancel });
    const [moved, removed] = [at(0), at(1)];
    const apply = vi.fn<(result: unknown) => void>();
    const outcomes = [moved, removed].map((key) => checks.run(key, () => Promise.resolve("done"), apply));
    form.run(() => {
      rows.move(moved, 2);
      rows.remove(removed);
      expect(checks.pending.has(removed)).toBe(true);
    });
    expect([checks.pending.has(moved), checks.pending.has(removed)]).toEqual([true, false]);
    expect(await Promise.all(outcomes)).toEqual([{ status: "fulfilled", value: "done" }, { status: "cancelled" }]);
    expect(apply).toHaveBeenCalledOnce();
  });
});

describe("dispose", () => {
  it("reports every row once, keeps the values and lets go of the form", () => {
    const stale: string[] = [];
    const { form, rows, at, dispose, ids } = mount(undefined, { onStale: ({ id }) => { stale.push(id); } });
    form.rows("tags").insert(0, { name: "x" });
    const first = at(0);
    dispose();
    dispose();
    expect(stale).toEqual(["k0", "k1", "k2", "k0"]);
    expect(rows.get()).toEqual({ items: [], rows: [] });
    rows.remove(first);
    expect(ids()).toEqual([1, 2, 3]);
    form.field("members").setValue([a, a]);
    expect(ids()).toEqual([1, 1]);
  });

  it("lets go of the rows even when a status listener throws", () => {
    const { form, rows, dispose } = mount([a]);
    form.field("title").setValue("Team");
    void form.submit();
    form.status.subscribe(undo);
    expect(dispose).toThrow("undo");
    expect(rows.get().rows).toEqual([]);
  });

  it.each(["setup", "cleanup"])("lets go of the rows when the %s of a feature throws", (part) => {
    const onStale = vi.fn<(stale: Row) => void>();
    const failing = feature({
      name: "failing",
      setup: ({ onCleanup }) => {
        if (part === "setup") undo();
        onCleanup(undo);
      },
    });
    expect(() => {
      mountFields({
        definition: define({ fields: { members: each(row) }, defaultValues: { members: [a, b] } }),
        engine,
        rows: fieldRows({ onStale }),
        features: (plan) => pipe(plan, failing()),
      }).dispose();
    }).toThrow("undo");
    expect(onStale).toHaveBeenCalledTimes(2);
  });

  it("runs the features' cleanups while the rows and checks still work", () => {
    const log: string[] = [];
    const last = feature({ name: "last", setup: ({ onCleanup }, look: () => string) => onCleanup(() => { log.push(look()); }) });
    const { form, dispose } = mountFields({
      definition: define({
        fields: { name: field("", validateAsync(() => new Promise<undefined>(() => {}))), members: each(row) },
        defaultValues: { members: [a, b] },
      }),
      engine,
      rows: fieldRows({ onStale: () => { log.push("row released"); } }),
      timing: fieldTiming({ on: "input" }),
      features: (plan, given) =>
        pipe(plan, last(() => `${given.rows("members").get().rows.length} rows, pending ${String(given.field("name").pending.get())}`)),
    });
    form.field("name").setValue("Grace");
    dispose();
    dispose();
    expect(log).toEqual(["2 rows, pending true", "row released", "row released"]);
  });
});
