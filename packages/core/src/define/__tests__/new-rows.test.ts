import { describe, expect, it, vi } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import type { FieldsetTimingOptions } from "../../validation/fieldset-timing.js";
import { validateAsync } from "../../validation/validate-async.js";
import { define } from "../define.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withTimedValidation } from "../with-validation.js";
import { merge } from "../merge.js";

const error = (message: string) => ({ message });
const at = (message: string, ...path: PropertyKey[]) => ({ message, path });
const required = (value: string) => (value ? undefined : error("Required"));
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

interface Line { id: string; name: string; price: string; ship: { city: string }; tags: { label: string }[] }
const line = (id: string, name = "", price = ""): Line => ({ id, name, price, ship: { city: "x" }, tags: [] });
const keyOf = ({ id }: { id: string }) => id;
const some = (lines: readonly unknown[]) => (lines.length > 2 ? error("Too many lines") : undefined);

const timed = (options?: FieldsetTimingOptions) => pipe(define, withFields, withRows, withTimedValidation(fieldTiming(options)));

const mount = (lines: Line[], options: FieldsetTimingOptions = { on: "submit" }, name = field("", validate(required))) => {
  const row = {
    id: field(""),
    name,
    price: field("", validate(required)),
    ship: fieldset({ city: field("", validate(required)) }),
    tags: each({ label: field("", validate(required)) }),
  };
  const { form } = mountDefinition(timed(options)({
    fields: { title: field("", validate(required)), lines: field(each(row, { keyOf }), validate(some)) },
    defaultValues: { title: "T", lines },
  }));
  const rows = form.rows("lines");
  const rowAt = (index: number) => {
    const found = rows.get().rows[index];
    if (!found) throw new Error(`There is no row ${index}.`);
    return found;
  };
  /** The messages on each field of the row at `index`. */
  const shown = (index: number) => ({
    name: rows.field(rowAt(index), "name").get().errors.map(({ message }) => message),
    price: rows.field(rowAt(index), "price").get().errors.map(({ message }) => message),
    city: rows.field(rowAt(index), "ship").field("city").get().errors.map(({ message }) => message),
  });
  let next = 0;
  const append = () => { rows.append({ id: `new${next++}` }); };
  return { form, rows, rowAt, shown, append };
};

const quiet = { name: [], price: [], city: [] };
const empty = { name: ["Required"], price: ["Required"], city: ["Required"] };

describe("a new row", () => {
  it("shows nothing until the next submit, which still refuses it", async () => {
    const { form, shown, append } = mount([line("a")]);
    expect((await form.submit()).status).toBe("invalid");
    const refused = [at("Required", "lines", 0, "name"), at("Required", "lines", 0, "price")];
    expect(form.get().issues).toEqual({ lines: refused });
    append();
    expect(shown(1)).toEqual(quiet);
    // The row that was refused keeps its issues, as the same objects.
    expect(form.get().issues).toEqual({ lines: refused });
    expect(form.get().issues.lines?.[0]).toBe(form.get().issues.lines?.[0]);
    const result = await form.submit();
    expect(result.status).toBe("invalid");
    expect(shown(1)).toEqual(empty);
  });

  it("keeps the issues of the other rows as the same objects", async () => {
    const { form, append } = mount([line("a")]);
    await form.submit();
    const [first] = form.get().issues.lines ?? [];
    append();
    expect(form.get().issues.lines?.[0]).toBe(first);
  });

  it("checks each field once it is edited, and the fields beside it still wait", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    const name = rows.field(rowAt(1), "name");
    name.setValue("N");
    expect(shown(1)).toEqual(quiet);
    name.setValue("");
    expect(shown(1)).toEqual({ ...quiet, name: ["Required"] });
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "name")] });
    const city = rows.field(rowAt(1), "ship").field("city");
    city.setValue("C");
    city.setValue("");
    expect(shown(1)).toEqual({ name: ["Required"], price: [], city: ["Required"] });
  });

  it("checks a field that is blurred, under every `on`", async () => {
    for (const on of ["submit", "blur", "input"] as const) {
      const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")], { on });
      await form.validate();
      append();
      expect(shown(1)).toEqual(quiet);
      rows.field(rowAt(1), "price").handleBlur();
      expect(shown(1)).toEqual({ ...quiet, price: ["Required"] });
      expect(rows.field(rowAt(1), "price").get().touched).toBe(true);
      rows.field(rowAt(1), "ship").field("city").handleBlur();
      expect(shown(1)).toEqual({ name: [], price: ["Required"], city: ["Required"] });
    }
  });

  it("waits for the blur when `on` is blur, while an edit elsewhere still checks the rest", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")], { on: "blur" });
    await form.validate();
    append();
    const name = rows.field(rowAt(1), "name");
    name.setValue("N");
    name.setValue("");
    expect(shown(1)).toEqual(quiet);
    rows.field(rowAt(0), "name").setValue("");
    expect(shown(0)).toEqual({ ...quiet, name: ["Required"] });
    expect(shown(1)).toEqual(quiet);
    name.handleBlur();
    expect(shown(1)).toEqual({ ...quiet, name: ["Required"] });
    // A blur of the whole array checks all of it, as before.
    form.field("lines").handleBlur();
    expect(shown(1)).toEqual(empty);
  });

  it("keeps the array's whole first check when the array is blurred under another `on`", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    form.field("lines").handleBlur();
    expect(shown(1)).toEqual(quiet);
    rows.field(rowAt(0), "name").setValue("");
    expect(shown(0)).toEqual({ ...quiet, name: ["Required"] });
  });

  it("still shows the array's own issue and the issues of the other rows", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a"), line("b", "B", "2")]);
    await form.submit();
    append();
    expect(form.get().issues.lines).toEqual([
      at("Too many lines", "lines"),
      at("Required", "lines", 0, "name"),
      at("Required", "lines", 0, "price"),
    ]);
    rows.field(rowAt(1), "price").setValue("");
    expect(shown(1)).toEqual({ ...quiet, price: ["Required"] });
    expect(shown(2)).toEqual(quiet);
    rows.remove(rowAt(2));
    expect(form.get().issues.lines).toEqual([
      at("Required", "lines", 0, "name"),
      at("Required", "lines", 0, "price"),
      at("Required", "lines", 1, "price"),
    ]);
  });

  it("follows the row through moves, and a second appended row waits on its own", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a"), line("b", "B", "2")]);
    await form.submit();
    append();
    const added = rowAt(2);
    rows.move(added, 0);
    expect(shown(0)).toEqual(quiet);
    expect(shown(1)).toEqual({ ...quiet, name: ["Required"], price: ["Required"] });
    rows.field(added, "name").handleBlur();
    rows.remove(rowAt(1));
    append();
    rows.move(added, 2);
    expect(form.get().issues).toEqual({ lines: [at("Too many lines", "lines"), at("Required", "lines", 2, "name")] });
    expect([rowAt(0), rowAt(2)].map(({ id }) => id)).toEqual([rows.get().rows[0]?.id, added.id]);
    expect(shown(1)).toEqual(quiet);
  });

  it("keeps a row's identity and waiting when the whole array is reordered by key", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a")]);
    await form.submit();
    append();
    const [a, added] = [rowAt(0), rowAt(1)];
    const { lines } = form.get().values;
    form.field("lines").setValue([1, 0].flatMap((index) => lines[index] ?? []));
    expect(rows.get().rows).toEqual([added, a]);
    expect(shown(0)).toEqual(quiet);
    expect(shown(1)).toEqual({ ...quiet, name: ["Required"], price: ["Required"] });
  });

  it("is forgotten by a reset, which matches rows by key as before", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a")]);
    await form.submit();
    append();
    const a = rowAt(0);
    form.reset();
    expect(rows.get().rows).toEqual([a]);
    expect(form.get().issues).toEqual({});
    append();
    expect(shown(1)).toEqual(quiet);
    await form.submit();
    expect(shown(1)).toEqual(empty);
    form.reset({ values: { title: "T", lines: [line("new0"), line("a", "A", "1")] } });
    expect(rows.get().rows[1]).toBe(a);
    expect(form.get().issues).toEqual({});
  });

  it("shows the errors that are put on its fields, such as a server's", async () => {
    const { form, rows, rowAt, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    const name = rows.field(rowAt(1), "name");
    name.setErrors(error("Taken"));
    expect(name.get().errors).toEqual([at("Taken", "lines", 1, "name")]);
    expect(form.get().issues).toEqual({});
    rows.move(rowAt(1), 0);
    expect(name.get().errors).toEqual([at("Taken", "lines", 0, "name")]);
  });

  it("is taken back with the append when the run around it throws", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    const before = form.get();
    expect(() => form.run(() => {
      append();
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    // A row with a key that is taken is refused before anything waits.
    expect(() => { rows.append({ id: "a" }); }).toThrow(/Two rows have the key "a"/);
    // The refused row left nothing behind, so an edit of the first row shows as before.
    rows.field(rowAt(0), "name").setValue("");
    expect(shown(0)).toEqual({ ...quiet, name: ["Required"] });
  });

  it("doesn't wait when the array had no first check, or only parts of it had", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a")], { on: "blur" });
    append();
    expect(form.get().issues).toEqual({});
    rows.field(rowAt(0), "name").handleBlur();
    append();
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 0, "name")] });
    rows.field(rowAt(2), "name").handleBlur();
    expect(shown(2)).toEqual({ ...quiet, name: ["Required"] });
    expect(shown(1)).toEqual(quiet);
    expect((await form.validate()).status).toBe("invalid");
    expect(shown(1)).toEqual(empty);
  });

  it("is checked whole by `validate`", async () => {
    const { form, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    expect((await form.validate(["lines"])).status).toBe("invalid");
    expect(shown(1)).toEqual(empty);
  });

  it("waits the same after `insert`, at any index and with any values", async () => {
    const { form, rows, rowAt, shown } = mount([line("a"), line("b", "B", "2")]);
    await form.submit();
    const refused = { ...quiet, name: ["Required"], price: ["Required"] };
    // Each index puts it somewhere else, clamped.
    for (const [index, to] of [[1, 1], [-5, 0], [99, 4]] as const) {
      rows.insert(index, line(`i${index}`, "Prefilled"));
      expect(shown(to)).toEqual(quiet);
    }
    expect([0, 1, 2, 3, 4].map((index) => shown(index))).toEqual([quiet, refused, quiet, quiet, quiet]);
    rows.field(rowAt(4), "price").handleBlur();
    expect(shown(4)).toEqual({ ...quiet, price: ["Required"] });
    expect((await form.submit()).status).toBe("invalid");
    expect(shown(4)).toEqual({ ...quiet, price: ["Required"] });
    expect(shown(0)).toEqual({ ...quiet, price: ["Required"] });
  });

  it("waits with `on: \"input\"` even when adding it is the array's first edit", () => {
    const { rows, rowAt, shown, append } = mount([line("a")], { on: "input" });
    append();
    // The edit of the array checked the row that was there.
    expect(shown(0)).toEqual({ ...quiet, name: ["Required"], price: ["Required"] });
    expect(shown(1)).toEqual(quiet);
    append();
    expect(shown(2)).toEqual(quiet);
    rows.field(rowAt(1), "ship").field("city").setValue("C");
    rows.field(rowAt(1), "ship").field("city").setValue("");
    expect(shown(1)).toEqual({ ...quiet, city: ["Required"] });
    expect(shown(2)).toEqual(quiet);
  });

  it("counts a `set` of the row as an edit of the fields it changes, and a write of the same value as none", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    rows.field(rowAt(1), "name").setValue("");
    rows.field(rowAt(1), "ship").field("city").setValue("");
    rows.field(rowAt(0), "name").setValue("B");
    expect(shown(1)).toEqual(quiet);
    const [, item] = rows.get().items;
    if (!item) throw new Error("There is no item.");
    rows.set(rowAt(1), { ...item, price: "2" });
    rows.set(rowAt(1), { ...item, price: "" });
    expect(shown(1)).toEqual({ ...quiet, price: ["Required"] });
  });

  it("waits again when the array it was in comes back", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    const added = rowAt(1);
    // The state only types it as readonly.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const before = form.get().values.lines as Line[];
    rows.remove(added);
    append();
    expect(shown(1)).toEqual(quiet);
    // The same array has the same rows, as after an undo.
    form.field("lines").setValue(before);
    expect(rowAt(1)).toBe(added);
    expect(shown(1)).toEqual(quiet);
  });

  it("goes on waiting when a check that started before it settles", async () => {
    const answers: ((error: { message: string } | undefined) => void)[] = [];
    const ask = () => new Promise<{ message: string } | undefined>((resolve) => { answers.push(resolve); });
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")], { on: "submit" }, field("", validateAsync(ask)));
    const submitted = form.submit();
    await settle();
    append();
    await settle();
    expect(answers).toHaveLength(2);
    answers[0]?.(error("Old"));
    await submitted;
    expect(shown(1)).toEqual(quiet);
    answers[1]?.(error("Taken"));
    await settle();
    expect(shown(0)).toEqual({ ...quiet, name: ["Taken"] });
    expect(shown(1)).toEqual(quiet);
    // An answer for the field that was edited meanwhile still counts, and the row beside it still waits.
    append();
    rows.field(rowAt(1), "name").setValue("N");
    await settle();
    for (const answer of answers.slice(2)) answer(error("Late"));
    await settle();
    expect(shown(1)).toEqual({ ...quiet, name: ["Late"] });
    expect(shown(2)).toEqual(quiet);
  });

  it("waits in an array of a row whose whole value was edited or blurred", async () => {
    for (const on of ["submit", "blur"] as const) {
      const { form, rows, rowAt, append } = mount([line("a", "A", "1")], { on });
      await form.submit();
      append();
      const tags = rows.field(rowAt(1), "tags");
      const inner = rows.rows(rowAt(1), "tags");
      tags.handleBlur();
      tags.setValue([{ label: "" }]);
      expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "tags", 0, "label")] });
      inner.append();
      inner.insert(0, { label: "" });
      expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "tags", 1, "label")] });
      // As for the top-level array, its blur checks the new rows only with `on: "blur"`.
      tags.handleBlur();
      expect(form.get().issues.lines).toHaveLength(on === "blur" ? 3 : 1);
      inner.append();
      expect(form.get().issues.lines).toHaveLength(on === "blur" ? 3 : 1);
      expect(rows.field(rowAt(1), "name").get().errors).toEqual([]);
    }
  });

  it("waits in an array that was blurred before the array around it had a check", () => {
    const { form, rows, rowAt, shown } = mount([line("a")], { on: "blur" });
    const inner = rows.rows(rowAt(0), "tags");
    rows.field(rowAt(0), "tags").handleBlur();
    inner.append();
    expect(form.get().issues).toEqual({});
    const [tag] = inner.get().rows;
    if (!tag) throw new Error("There is no tag.");
    inner.field(tag, "label").handleBlur();
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 0, "tags", 0, "label")] });
    // The fields that had no first check still have none.
    expect(shown(0)).toEqual(quiet);
  });

  it("runs no check of a field that waits", async () => {
    const ask = vi.fn<(value: string) => Promise<undefined>>(async () => undefined);
    const { form, rows, rowAt, append } = mount([line("a", "A", "1")], { on: "submit" }, field("", validateAsync(ask)));
    await form.submit();
    ask.mockClear();
    append();
    rows.field(rowAt(1), "price").setValue("2");
    rows.field(rowAt(0), "price").setValue("3");
    await settle();
    expect(ask.mock.calls.map(([value]) => value)).toEqual(["A", "A", "A"]);
    ask.mockClear();
    rows.field(rowAt(1), "name").setValue("N");
    await settle();
    expect(ask.mock.calls.map(([value]) => value)).toEqual(["A", "N"]);
  });

  it("waits in a row of a row, where an edit doesn't count for the array around it", async () => {
    const { form, rows, rowAt, shown, append } = mount([line("a", "A", "1")]);
    await form.submit();
    append();
    const tags = rows.rows(rowAt(1), "tags");
    tags.append();
    expect(form.get().issues).toEqual({});
    const [tag] = tags.get().rows;
    if (!tag) throw new Error("There is no tag.");
    tags.field(tag, "label").handleBlur();
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "tags", 0, "label")] });
    tags.append();
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "tags", 0, "label")] });
    expect(shown(1)).toEqual(quiet);
    // In a row that doesn't wait, a new row of its own does.
    const old = rows.rows(rowAt(0), "tags");
    old.append();
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 1, "tags", 0, "label")] });
    await form.submit();
    expect(form.get().issues.lines).toHaveLength(6);
  });
});

describe("a new row in a form with a schema", () => {
  type Values = { lines: { name: string; price: string }[] };
  const schema: StandardSchemaV1<Values, Values> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate(value) {
        // The form gives the schema its values.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const values = value as Values;
        const { lines } = values;
        const issues = lines.flatMap(({ name, price }, index) => [
          ...(name ? [] : [at("Required", "lines", index, "name")]),
          ...(price ? [] : [at("Required", "lines", index, "price")]),
        ]);
        if (lines.length === 0) issues.push(at("Add a line", "lines"));
        return issues.length > 0 ? { issues } : { value: values };
      },
    },
  };

  it("hides the schema's issues in the row until its fields are edited", async () => {
    const lines = each({ name: field(""), price: field("") });
    const defineDocument = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "submit" })), withSchema());
    const { form } = mountDefinition(defineDocument({ fields: merge(schema, { lines }), defaultValues: { lines: [] } }));
    const rows = form.rows("lines");
    expect((await form.submit()).status).toBe("invalid");
    expect(form.get().issues).toEqual({ lines: [at("Add a line", "lines")] });
    rows.append();
    expect(form.get().issues).toEqual({});
    const [added] = rows.get().rows;
    if (!added) throw new Error("There is no row.");
    rows.field(added, "name").setValue("N");
    rows.field(added, "name").setValue("");
    expect(form.get().issues).toEqual({ lines: [at("Required", "lines", 0, "name")] });
    expect((await form.submit()).status).toBe("invalid");
    expect(form.get().issues.lines).toEqual([at("Required", "lines", 0, "name"), at("Required", "lines", 0, "price")]);
  });
});
