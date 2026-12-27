import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../define/definition.js";
import { fieldRows } from "../../define/field-rows.js";
import { mountForm } from "../../define/headless.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { connection } from "../connection.js";
import { history } from "../history.js";
import { journal } from "../journal.js";
import { persist } from "../persist.js";

const engine = createSubmissionEngine;

/** Storage that holds `values` as the draft. */
function draftOf(values: object) {
  let text: string | null = JSON.stringify(values);
  return {
    storage: {
      getItem: () => text,
      setItem: (_key: string, value: string) => { text = value; },
      removeItem: () => { text = null; },
    },
    /** What is saved once the page has been idle. */
    saved: (): unknown => {
      vi.runAllTimers();
      return text === null ? undefined : JSON.parse(text);
    },
  };
}

function setup({ first = "history" }: { first?: "history" | "persist" } = {}) {
  const { storage, saved } = draftOf({ phone: "1", code: "9" });
  const { form } = mountForm({
    definition: defineForm({ defaultValues: { phone: "", code: "", note: "" }, onSubmit: () => {} }),
    engine,
    features: (plan, made) => {
      const base = pipe(plan, journal(), connection());
      const options = { key: "draft", storage };
      return first === "history" ? pipe(base, history(made), persist(made, options)) : pipe(base, persist(made, options), history(made));
    },
  });
  const { undo, redo, status } = form.history;
  return { form, saved, undo, redo, status, values: () => form.get().values };
}

const restored = { phone: "1", code: "9", note: "" };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("history of a form with a restored draft", () => {
  it("drops a redo that would only repeat the restored value", () => {
    const { form, undo, redo, status } = setup();
    form.field("phone").setValue("1");
    undo();
    form.connection.connect();
    expect(status.get()).toEqual({ canUndo: false, canRedo: false });
    expect(redo()).toBe(false);
  });

  it("keeps the undo position when the draft makes earlier steps redundant", () => {
    const { form, undo, redo, values, status } = setup();
    form.field("phone").setValue("1");
    form.field("phone").setValue("");
    form.field("note").setValue("keep");
    form.connection.connect();
    expect(undo()).toBe(true);
    expect(values()).toEqual(restored);
    expect(status.get()).toEqual({ canUndo: false, canRedo: true });
    expect(redo()).toBe(true);
    expect(values()).toEqual({ ...restored, note: "keep" });
  });

  it.each(["history", "persist"] as const)("has no step for the draft, with %s first", (first) => {
    const { form, undo, status, values } = setup({ first });
    const flags = vi.fn<() => void>();
    status.subscribe(flags);
    form.connection.connect();
    expect(status.get()).toEqual({ canUndo: false, canRedo: false });
    expect(flags).not.toHaveBeenCalled();
    expect(undo()).toBe(false);
    expect(values()).toEqual(restored);
  });

  it("undoes later edits back to the draft, and saves each replay", () => {
    const { form, saved, undo, redo, values } = setup();
    form.connection.connect();
    form.field("phone").setValue("2");
    expect(saved()).toEqual({ ...restored, phone: "2" });
    expect(undo()).toBe(true);
    expect(saved()).toEqual(restored);
    expect(undo()).toBe(false);
    expect(redo()).toBe(true);
    expect(saved()).toEqual({ ...restored, phone: "2" });
    form.connection.disconnect();
    form.connection.connect();
    expect(undo()).toBe(true);
    expect(values()).toEqual(restored);
  });

  it("keeps the steps from before the first connect, done and undone", () => {
    const { form, saved, undo, redo, status, values } = setup();
    form.field("phone").setValue("new");
    form.field("note").setValue("n");
    undo();
    form.connection.connect();
    expect(status.get()).toEqual({ canUndo: true, canRedo: true });
    expect(values()).toEqual({ phone: "new", code: "9", note: "" });
    redo();
    expect(values()).toEqual({ phone: "new", code: "9", note: "n" });
    undo();
    undo();
    expect(values()).toEqual({ phone: "", code: "9", note: "" });
    expect(undo()).toBe(false);
    expect(saved()).toEqual({ phone: "", code: "9", note: "" });
  });

  it("goes back to the draft from an edit that was undone before the restore", () => {
    const { form, undo, redo, values } = setup();
    form.field("phone").setValue("new");
    undo();
    form.connection.connect();
    expect(values()).toEqual(restored);
    redo();
    expect(values()).toEqual({ ...restored, phone: "new" });
    undo();
    expect(values()).toEqual(restored);
  });

  it("keeps the draft under edits that had put the default back", () => {
    const { form, undo, redo, values } = setup();
    form.field("phone").setValue("x");
    form.field("phone").setValue("");
    form.connection.connect();
    expect(values()).toEqual(restored);
    undo();
    expect(values()).toEqual({ ...restored, phone: "x" });
    undo();
    expect(values()).toEqual(restored);
    redo();
    redo();
    expect(values()).toEqual(restored);
  });

  it.each(["form", "field", "journal"] as const)("records what a %s listener writes on the restore as a step of its own", (where) => {
    const { form, saved, undo, values } = setup();
    let writes = 0;
    const write = () => {
      if (writes++ === 0) form.field("phone").setValue("formatted");
    };
    if (where === "journal") form.journal.subscribe(write);
    else (where === "form" ? form : form.field("phone")).subscribe(write);
    form.connection.connect();
    expect(values()).toEqual({ ...restored, phone: "formatted" });
    expect(undo()).toBe(true);
    expect(values()).toEqual(restored);
    expect(undo()).toBe(false);
    expect(saved()).toEqual(restored);
  });

  it("records nothing of a draft restored after a reset, nor when a listener throws", () => {
    const { form, undo, values } = setup();
    form.field("phone").setValue("x");
    form.reset();
    form.subscribe(() => { throw new Error("listener"); });
    expect(() => { form.connection.connect(); }).toThrow("listener");
    expect(values()).toEqual(restored);
    expect(undo()).toBe(false);
  });

  it("replays rows across the restore with the right items", () => {
    const { storage, saved } = draftOf({ members: [{ id: 7 }, { id: 8 }] });
    const { form } = mountFields({
      definition: pipe(defineForm, withFields, withOutput)({
        fields: { members: each({ id: field(0) }) },
        defaultValues: { members: [{ id: 1 }, { id: 2 }] },
        onSubmit: () => {},
      }),
      engine,
      rows: fieldRows(),
      features: (plan, made) => pipe(plan, journal(), connection(), history(made), persist(made, { key: "draft", storage })),
    });
    const rows = form.rows("members");
    const ids = () => form.get().values.members.map(({ id }) => id);
    const [first] = rows.get().rows;
    if (!first) throw new Error("There is no row.");
    rows.move(first, 1);
    form.history.undo();
    form.connection.connect();
    expect(ids()).toEqual([7, 8]);
    form.history.redo();
    expect(ids()).toEqual([2, 1]);
    const before = rows.get().rows;
    form.history.undo();
    expect(ids()).toEqual([7, 8]);
    // Other items, so no row held from before may name one of them.
    expect(rows.get().rows.some((row) => before.includes(row))).toBe(false);
    expect(saved()).toEqual({ members: [{ id: 7 }, { id: 8 }] });
  });
});
