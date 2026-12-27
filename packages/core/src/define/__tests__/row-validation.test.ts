import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { Row } from "../../fields/rows.js";
import { schemaField } from "../../fields/schema.js";
import { errorPath, mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { validateAsync } from "../../validation/validate-async.js";
import { withFeature } from "../custom-feature.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

declare function setTimeout(run: () => void, ms: number): unknown;

interface Member {
  id: number;
  email: string;
  phones: { number: string }[];
}

const defineChecked = pipe(define, withFields, withRows, withValidation);
const required = (value: string) => (value ? undefined : { message: "Required" });
const member = (id: number, email = `m${id}`, ...phones: string[]): Member => ({ id, email, phones: phones.map((number) => ({ number })) });
const [a, b, c] = [member(1), member(2, ""), member(3, "", "5", "")];
const duplicate = /Two rows have the key 1\b/;
const undo = () => { throw new Error("undo"); };

const row = { id: field(0), email: field("", validate(required)), phones: each({ number: field("", validate(required)) }) };
const few = validate((rows: readonly unknown[]) => (rows.length > 2 ? { message: "At most 2" } : undefined));

function mount(members: Member[] = [a, b, c], keyed = true) {
  const onSubmit = vi.fn<(values: unknown) => void>();
  const declared = keyed ? each(row, { keyOf: ({ id }) => id }) : each(row);
  const mounted = mountDefinition(defineChecked({
    fields: { title: field("", validate(required)), members: field(declared, few), tags: each({ name: field("", validate(required)) }) },
    defaultValues: { members },
    onSubmit: (values) => { onSubmit(values); },
  }));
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
    ids: () => form.get().values.members.map(({ id }) => id),
    rowIds: () => rows.get().rows.map(({ id }) => id),
    /** The errors of the array as `path message`, after a check that both records agree. */
    shown: () => {
      const { issues, errors } = form.get();
      const list = errors.members ?? [];
      expect(list.slice(0, issues.members?.length ?? 0)).toEqual(issues.members ?? []);
      return list.map((error) => `${errorPath(error).join(".")} ${error.message}`);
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
    expect(() => mount([a, b, member(1)])).toThrow(duplicate);
    expect(() => mount([a, a], false)).not.toThrow();
  });

  it("has no rows without withRows", () => {
    const { form } = mountDefinition(pipe(define, withFields, withValidation)({ fields: { members: each(row, { keyOf: ({ id }) => id }) } }));
    expect(form).not.toHaveProperty("rows");
    expect(() => { form.field("members").setValue([a, a]); }).not.toThrow();
  });

  it("keeps two forms from one definition apart", () => {
    const definition = defineChecked({ fields: { members: each(row, { keyOf: ({ id }) => id }) }, defaultValues: { members: [a, b] } });
    const [one, two] = [mountDefinition(definition), mountDefinition(definition)];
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
    form.field("members").setValue([member(1), member(5), member(4)]);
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
    ["setValue", ({ form }) => { form.field("members").setValue([a, member(1)]); }],
    ["reset", ({ form }) => { form.reset({ values: { title: "", members: [a, a], tags: [] } }); }],
  ];
  it.each(writes)("refuse a duplicate key from %s before anything changes", async (_name, write) => {
    const made = mount();
    await made.form.submit();
    const before = [made.form.get(), made.rows.get()];
    const heard = vi.fn<() => void>();
    made.form.subscribe(heard);
    expect(() => { write(made); }).toThrow(duplicate);
    expect(made.form.get()).toBe(before[0]);
    expect(made.rows.get()).toBe(before[1]);
    expect(heard).not.toHaveBeenCalled();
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
    const { form, rows, at, shown } = mount([a, b], false);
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

  it("stay in front of user errors, which a write that isn't an edit keeps", async () => {
    const { form, rows, at, shown } = mount([a, b]);
    await form.submit();
    form.field("members").setErrors({ message: "Plain" });
    rows.field(at(0), "email").setErrors({ message: "Taken" });
    form.field("members").setValue([b, a], { edited: false });
    expect(shown()).toEqual(["members.0.email Required", " Plain", "members.1.email Taken"]);
    // An edit clears the array's own, and the row's field didn't change.
    form.field("members").setValue([a, b]);
    expect(shown()).toEqual(["members.1.email Required", "members.0.email Taken"]);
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

describe("going back to the starting array", () => {
  const gone = ["members At most 2", "members.2.email Required", "members.2.phones.1.number Required"];

  it.each([true, false])("keeps rows and issues when a run only moved rows (keyOf: %s)", async (keyed) => {
    const { form, members, rows, at, shown, rowIds } = mount(undefined, keyed);
    await form.submit();
    const start = form.get();
    form.run(() => {
      rows.move(at(2), 0);
      rows.move(at(0), 2);
      expect(shown()).toEqual(invalid);
      form.field("members").setValue(members);
    });
    expect(form.get().issues).toEqual(start.issues);
    expect(rowIds()).toEqual(["k0", "k1", "k2"]);
  });

  it.each(["in the same run", "after a commit"])("doesn't bring back the issues of a removed row %s", async (when) => {
    const { form, members, rows, at, shown } = mount();
    await form.submit();
    const remove = () => { rows.remove(at(1)); };
    const restore = () => { form.field("members").setValue(members); };
    if (when === "after a commit") {
      remove();
      restore();
    } else {
      form.run(() => {
        remove();
        restore();
      });
    }
    expect(shown()).toEqual(gone);
    // The other rows' issues still follow them.
    rows.move(at(2), 0);
    expect(shown()).toEqual(["members At most 2", "members.0.email Required", "members.0.phones.1.number Required"]);
  });

  it("survives a nested run that throws, whichever half it undoes", async () => {
    const { form, members, rows, at, shown } = mount();
    await form.submit();
    const restore = () => { form.field("members").setValue(members); };
    form.run(() => {
      rows.remove(at(1));
      const removed = shown();
      for (const change of [restore, () => { rows.remove(at(1)); }]) {
        expect(() => form.run(() => {
          change();
          undo();
        })).toThrow("undo");
        expect(shown()).toEqual(removed);
      }
      restore();
    });
    expect(shown()).toEqual(gone);
  });

  it("brings nothing back after a reset", async () => {
    const { form, members, rows, at, shown } = mount();
    await form.submit();
    form.reset();
    expect([form.get().issues, form.get().errors]).toEqual([{}, {}]);
    form.run(() => {
      rows.remove(at(1));
      form.field("members").setValue(members);
    });
    expect(shown()).toEqual([]);
    rows.remove(at(1));
    form.reset();
    expect(form.get().values.members).toBe(members);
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
  const mounted = mountDefinition(defineChecked({ fields: { lines }, defaultValues: { lines: [{ id: 1, name: "slow" }, { id: 2, name: "" }] } }));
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
});

describe("dispose", () => {
  it("keeps the values and the rows", () => {
    const { form, rows, at, dispose, ids, rowIds } = mount();
    const first = at(0);
    dispose();
    dispose();
    expect([ids(), rowIds()]).toEqual([[1, 2, 3], ["k0", "k1", "k2"]]);
    rows.move(first, 2);
    expect([ids(), rowIds()]).toEqual([[2, 3, 1], ["k1", "k2", "k0"]]);
    expect(() => { form.field("members").setValue([a, a]); }).toThrow(duplicate);
  });

  it("stops the checks, then runs the features' cleanups while the rows still work", () => {
    const log: string[] = [];
    const team = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({
      fields: { name: field("", validateAsync(() => new Promise<undefined>(() => {}))), members: each(row) },
      defaultValues: { members: [a, b] },
    });
    const { form, connect, dispose } = mountDefinition(withFeature(team, "last", (given, onConnect) => {
      onConnect(() => () => { log.push(`${given.rows("members").get().rows.length} rows, pending ${String(given.field("name").pending.get())}`); });
      return {};
    }));
    connect();
    form.field("name").setValue("Grace");
    expect(form.field("name").pending.get()).toBe(true);
    dispose();
    dispose();
    expect(log).toEqual(["2 rows, pending false"]);
  });
});
