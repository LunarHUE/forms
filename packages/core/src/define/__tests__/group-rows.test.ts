import { describe, expect, it, vi } from "vitest";
import { mount as mountDefinition } from "../../__tests__/contracts/fixtures/mount.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { validateAsync } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

// Rows of an `each` in a group have no `rows` of their own, but their issues still follow them.

interface Person { id: string; name: string; tags: { id: string; label: string }[] }

const good = validate((value: string) => (value.startsWith("bad") ? { message: value } : undefined));
const keyOf = ({ id }: { id: string }) => id;
const person = (id: string, name = `bad ${id}`, ...labels: string[]): Person => ({ id, name, tags: labels.map((label) => ({ id: label, label })) });
const [a, b, c] = [person("a"), person("b", "ok"), person("c", "ok", "ok", "bad tag")];

/** People in a group of the form, and in a group of the second of two tracked rows. */
function mount(keyed = true) {
  const row = { id: field(""), name: field("", good), tags: each({ id: field(""), label: field("", good) }, { keyOf }) };
  const group = fieldset({ title: field(""), people: each(row, keyed ? { keyOf } : {}) });
  const form = mountDefinition(pipe(define, withFields, withRows, withValidation)({
    fields: { group, teams: each({ id: field(""), group }, { keyOf }) },
    defaultValues: {
      group: { title: "Team", people: [a, b, c] },
      teams: [{ id: "x", group: { title: "", people: [] } }, { id: "y", group: { title: "", people: [a, b, c] } }],
    },
  }));
  const paths = (key: "group" | "teams") => form.field(key).get().errors.map(({ message, ...error }) => `${"path" in error ? String(error.path) : ""}: ${message}`);
  return {
    form,
    paths,
    write: (people: Person[]) => {
      form.run(() => {
        form.field("group").setValue({ title: "Team", people });
        const rows = form.rows("teams");
        const team = rows.get().rows.find((_, index) => rows.get().items[index]?.id === "y");
        if (team) rows.field(team, "group").setValue({ title: "", people });
      });
    },
    /** The issues in both places, from the people on, which have to be the same. */
    shown: () => {
      const [first, second] = [paths("group"), paths("teams")].map((list) => list.map((path) => path.replace(/^.*?people,/, "")));
      expect(second).toEqual(first);
      return first;
    },
  };
}

const invalid = ["0,name: bad a", "2,tags,1,label: bad tag"];

describe("issues of rows in a group", () => {
  it("follow swaps at two levels, in the commit of the write", async () => {
    const { form, write, shown } = mount();
    expect((await form.submit()).status).toBe("invalid");
    expect(shown()).toEqual(invalid);
    const seen: unknown[] = [];
    form.subscribe(() => { seen.push(shown()); });
    write([{ ...c, tags: person("c", "ok", "bad tag", "ok").tags }, b, { ...a, name: "bad edit" }]);
    expect(seen).toEqual([["2,name: bad a", "0,tags,0,label: bad tag"]]);
  });

  it("go away with a removed row, and not to the one that took its index", async () => {
    const { form, write, shown } = mount();
    await form.submit();
    write([b, c]);
    expect(shown()).toEqual(["1,tags,1,label: bad tag"]);
    write([b, { ...c, tags: c.tags.slice(0, 1) }]);
    expect(shown()).toEqual([]);
  });

  it("follow the row objects without keyOf, and stay with an edited one", async () => {
    const { form, write, shown } = mount(false);
    await form.submit();
    write([{ ...a, name: "bad edit" }, c, b]);
    expect(shown()).toEqual(["0,name: bad a", "1,tags,1,label: bad tag"]);
    write([c, b]);
    expect(shown()).toEqual(["0,tags,1,label: bad tag"]);
  });

  it("follow the tracked row around the group too", async () => {
    const { form, write, paths } = mount();
    await form.submit();
    const rows = form.rows("teams");
    const [, team] = rows.get().rows;
    if (!team) throw new Error("No row.");
    rows.move(team, 0);
    write([c, a]);
    expect(paths("teams")).toEqual(["teams,0,group,people,1,name: bad a", "teams,0,group,people,0,tags,1,label: bad tag"]);
    rows.remove(team);
    expect(paths("teams")).toEqual([]);
  });

  it("come back when a run throws", async () => {
    const { form, write, shown } = mount();
    await form.submit();
    const before = form.get();
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    expect(() => form.run(() => {
      write([c]);
      expect(shown()).toEqual(["0,tags,1,label: bad tag"]);
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    write([b, a]);
    expect(shown()).toEqual(["1,name: bad a"]);
  });

  it("keep the identity of what didn't move", async () => {
    const { form, write } = mount();
    await form.submit();
    const { issues } = form.get();
    write([a, person("b", "edited"), c]);
    expect(form.get().issues).toBe(issues);
  });

  it("move while a new timed check is pending", async () => {
    const check = validateAsync((value: string) => Promise.resolve(value === "bad" ? { message: "Bad" } : undefined));
    const form = mountDefinition(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))({
      fields: { group: fieldset({ people: each({ id: field(""), name: field("", check) }, { keyOf }) }) },
      defaultValues: { group: { people: [{ id: "a", name: "bad" }, { id: "b", name: "ok" }] } },
    }));
    await form.submit();
    const group = form.field("group");
    group.setValue({ people: [{ id: "b", name: "ok" }, { id: "a", name: "bad" }] });
    expect(group.pending.get()).toBe(true);
    expect(group.get().errors).toEqual([{ message: "Bad", path: ["group", "people", 1, "name"] }]);
  });
});
