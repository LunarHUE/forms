import { describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import type { Row } from "../fields/rows.js";
import { validateAsync } from "../validation/validate-async.js";
import { validateRows } from "../validation/validate-rows.js";
import { define } from "./define.js";
import type { HeadlessForm } from "./headless.js";
import { withFields } from "./with-fields.js";
import { type FormRows, withRows } from "./with-rows.js";
import { withValidation } from "./with-validation.js";

const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const notes = each({ id: field(""), text: field("", required) }, { keyOf: ({ id }) => id });
const tasks = each({ id: field(""), name: field("", required), at: { city: field("", required) }, notes }, { keyOf: ({ id }) => id });
type Note = { id: string; text: string };
type Task = { id: string; name: string; at: { city: string }; notes: Note[] };
type Values = { tasks: Task[] };
const note = (id: string, text = ""): Note => ({ id, text });
const task = (id: string, name: string, ...list: Note[]): Task => ({ id, name, at: { city: "x" }, notes: list });

const defineChecked = withValidation(withRows(withFields(define)));
const issue = (...path: (string | number)[]) => ({ message: "Required", path: ["tasks", ...path] });
const taken = { message: "Taken" };

/** The row at `index`. */
function at(rows: { get(this: void): { readonly rows: readonly Row[] } }, index: number): Row {
  const row = rows.get().rows[index];
  if (!row) throw new Error(`No row ${index}.`);
  return row;
}

function mount(values: Task[], list = tasks) {
  const onSubmit = vi.fn<(submitted: Values) => string>(() => "saved");
  const definition = defineChecked({ fields: { tasks: list }, defaultValues: { tasks: values }, onSubmit });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = definition["~mount"]().form as unknown as HeadlessForm<Values, string> & { readonly rows: FormRows<{ tasks: typeof tasks }> };
  return { form, rows: form.rows("tasks"), onSubmit };
}

/** The path of each issue of `tasks`. */
const paths = (form: Pick<HeadlessForm<Values, string>, "get">) =>
  form.get().issues.tasks?.map((error) => ("path" in error ? error.path : undefined));

/** The paths of a row's own issue, the array's and one in the row's group. */
const inPlace = (index: number) => [["tasks", index], ["tasks"], ["tasks", index, "at", "city"]];

describe("withValidation", () => {
  it("puts nested issues on their fields, and moves them with every parent in the same commit", async () => {
    const { form, rows, onSubmit } = mount([task("a", "", note("n1"), note("n2", "ok")), task("b", "B", note("n1", "ok"))]);
    const [a, b] = [at(rows, 0), at(rows, 1)];
    const inner = rows.rows(a, "notes");
    const n1 = at(inner, 0);
    const [text, name] = [inner.field(n1, "text"), rows.field(a, "name")];
    // The same keys and row ids in another parent, and a sibling.
    const other = rows.rows(b, "notes");
    const clean = [other.field(at(other, 0), "text"), inner.field(at(inner, 1), "text"), rows.field(b, "name")];
    const states = clean.map((handle) => handle.get());
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(onSubmit).not.toHaveBeenCalled();
    expect([name.get().errors, text.get().errors]).toEqual([[issue(0, "name")], [issue(0, "notes", 0, "text")]]);
    const seen: unknown[] = [];
    form.subscribe(() => { seen.push(paths(form)); });
    inner.move(n1, 1);
    rows.move(a, 1);
    expect(seen).toEqual([
      [["tasks", 0, "name"], ["tasks", 0, "notes", 1, "text"]],
      [["tasks", 1, "name"], ["tasks", 1, "notes", 1, "text"]],
    ]);
    expect([name.get().errors, text.get().errors]).toEqual([[issue(1, "name")], [issue(1, "notes", 1, "text")]]);
    expect(clean.map((handle, index) => handle.get() === states[index])).toEqual([true, true, true]);
    form.field("tasks").setValue([task("a", "", note("n0"), note("n1")), task("c", "")], { edited: false });
    // The rows with those keys keep their issues, and the new ones have none before the next submit.
    expect(paths(form)).toEqual([["tasks", 0, "name"], ["tasks", 0, "notes", 1, "text"]]);
    expect(text.get().errors).toEqual([issue(0, "notes", 1, "text")]);
    rows.remove(a);
    expect([form.get().errors, form.get().issues]).toEqual([{}, {}]);
  });

  it("keeps an issue through edits until a submit passes, which gets the edited values", async () => {
    const { form, rows, onSubmit } = mount([task("a", ""), task("b", "B")]);
    const name = rows.field(at(rows, 0), "name");
    await form.submit();
    const state = name.get();
    rows.field(at(rows, 1), "name").setValue("Bee");
    expect(name.get()).toBe(state);
    name.setValue("Ada");
    expect(name.get().errors).toEqual([issue(0, "name")]);
    const { values } = form.get();
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "saved" });
    expect(onSubmit.mock.calls[0]?.[0]).toBe(values);
    expect([form.get().errors, name.get().errors]).toEqual([{}, []]);
  });

  it("keeps user errors apart from issues", async () => {
    const { form, rows } = mount([task("a", ""), task("b", "")]);
    const [name, other] = [rows.field(at(rows, 0), "name"), rows.field(at(rows, 1), "name")];
    await form.submit();
    name.setErrors(taken);
    rows.move(at(rows, 0), 1);
    expect(name.get().errors).toEqual([issue(1, "name"), { ...taken, path: ["tasks", 1, "name"] }]);
    expect(paths(form)).toEqual([["tasks", 1, "name"], ["tasks", 0, "name"]]);
    name.setErrors([]);
    expect(form.get().errors).toEqual(form.get().issues);
    // An edit clears only the field's user errors.
    name.setErrors(taken);
    other.setErrors(taken);
    name.setValue("Ada");
    expect([name.get().errors.length, other.get().errors.length]).toEqual([1, 2]);
    // A submit replaces only the issues.
    await form.submit();
    expect([name.get().errors, other.get().errors]).toEqual([[], [issue(0, "name"), { ...taken, path: ["tasks", 0, "name"] }]]);
    form.reset();
    expect([form.get().errors, form.get().issues, other.get().errors]).toEqual([{}, {}, []]);
  });

  it("follows the issues of a group, a row and the array, and rolls them back", async () => {
    const checked = field(
      tasks,
      validateRows<Task>(() => [{ message: "Row", path: [0] }]),
      validate<Task[]>(() => ({ message: "All" })),
    );
    const { form, rows } = mount([{ ...task("a", "A"), at: { city: "" } }, task("b", "B")], checked);
    const a = at(rows, 0);
    await form.submit();
    const before = form.get();
    const json = JSON.stringify(before);
    expect(paths(form)).toEqual(inPlace(0));
    expect(rows.field(a, "at").get().errors).toEqual([issue(0, "at", "city")]);
    expect(() =>
      form.run(() => {
        rows.move(a, 1);
        expect(() => form.run(() => { rows.remove(a); expect(paths(form)).toEqual([["tasks"]]); throw new Error("inner"); })).toThrow("inner");
        expect(paths(form)).toEqual(inPlace(1));
        throw new Error("undo");
      }),
    ).toThrow("undo");
    expect(form.get()).toBe(before);
    expect(() => rows.insert(0, task("b", ""))).toThrow("Two rows have the key");
    expect(form.get()).toBe(before);
    rows.move(a, 1);
    expect(paths(form)).toEqual(inPlace(1));
    rows.remove(a);
    expect([paths(form), JSON.stringify(before)]).toEqual([[["tasks"]], json]);
  });

  it("drops the issue of a whole nested row with its parent, and brings it back with a rollback", async () => {
    const plain = each({ id: field(""), text: field("") }, { keyOf: ({ id }) => id });
    const inner = field(plain, validateRows<Note>((rows) => rows.flatMap(({ text }, index) => (text ? [] : [{ message: "Empty", path: [index] }]))));
    const checked = each({ id: field(""), name: field(""), at: { city: field("") }, notes: inner }, { keyOf: ({ id }) => id });
    const { form, rows } = mount([task("a", "A", note("n1", "ok"), note("n2")), task("b", "B", note("n1"))], checked);
    const a = at(rows, 0);
    await form.submit();
    const before = form.get();
    expect(paths(form)).toEqual([["tasks", 0, "notes", 1], ["tasks", 1, "notes", 0]]);
    expect(() => form.run(() => { rows.remove(a); expect(paths(form)).toEqual([["tasks", 0, "notes", 0]]); throw new Error("undo"); })).toThrow("undo");
    expect(form.get()).toBe(before);
    // The rollback left the issue on its row.
    rows.move(a, 1);
    rows.rows(a, "notes").move(at(rows.rows(a, "notes"), 1), 0);
    expect(paths(form)).toEqual([["tasks", 1, "notes", 0], ["tasks", 0, "notes", 0]]);
    rows.remove(a);
    expect(paths(form)).toEqual([["tasks", 0, "notes", 0]]);
    rows.remove(at(rows, 0));
    expect([form.get().issues, form.get().errors]).toEqual([{}, {}]);
  });

  it("follows a row without a key function", async () => {
    const loose = each({ name: field("", required) });
    const form = defineChecked({ fields: { loose }, defaultValues: { loose: [{ name: "" }, { name: "B" }] } })["~mount"]().form;
    const rows = form.rows("loose");
    const first = at(rows, 0);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    await (form as unknown as HeadlessForm<object, undefined>).submit();
    rows.move(first, 1);
    expect([rows.field(first, "name").get().errors, rows.field(at(rows, 0), "name").get().errors]).toEqual([[{ message: "Required", path: ["loose", 1, "name"] }], []]);
  });

  it("gives each form its own issues, and each instance its own fields", async () => {
    const team = defineChecked(({ limit }: { limit: number }) => ({
      fields: { tags: each({ label: field("", validate((value: string) => (value.length > limit ? { message: `Over ${limit}` } : undefined))) }) },
      defaultValues: { tags: [{ label: "four" }] },
    }));
    const forms = [team["~mount"]({ limit: 1 }).form, team["~mount"]({ limit: 9 }).form];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    for (const form of forms) await (form as unknown as HeadlessForm<object, undefined>).submit();
    expect(forms.map((form) => form.rows("tags").field(at(form.rows("tags"), 0), "label").get().errors.map(({ message }) => message))).toEqual([["Over 1"], []]);
  });

  it("settles as failed when a check throws, and keeps the issues", async () => {
    let broken = false;
    const failure = new Error("offline");
    const checked = field(tasks, validate<Task[]>(() => { if (broken) throw failure; }));
    const { form } = mount([task("a", "")], checked);
    await form.submit();
    const before = form.get();
    broken = true;
    expect(await form.submit()).toMatchObject({ status: "failed", error: failure });
    expect(form.get()).toBe(before);
  });

  it("places late issues where the rows are by then, drops stale ones, and writes none after a reset", async () => {
    const settle: (() => void)[] = [];
    const settleAll = () => { for (const next of settle.splice(0)) next(); };
    const late = validateAsync<string>(() => new Promise<{ message: string }>((resolve) => { settle.push(() => { resolve({ message: "Late" }); }); }));
    const slow = each({ id: field(""), name: field("", late) }, { keyOf: ({ id }) => id });
    const definition = defineChecked({ fields: { slow }, defaultValues: { slow: [{ id: "a", name: "" }, { id: "b", name: "" }, { id: "c", name: "" }] } });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const form = definition["~mount"]().form as unknown as HeadlessForm<object, undefined> & { readonly rows: FormRows<{ slow: typeof slow }> };
    const rows = form.rows("slow");
    const [a, b, c] = [at(rows, 0), at(rows, 1), at(rows, 2)];
    const errors = () => [a, b, c].map((row) => rows.field(row, "name").get().errors);
    const first = form.submit();
    rows.move(a, 2);
    rows.field(b, "name").setValue("Edited");
    rows.remove(c);
    settleAll();
    expect(await first).toMatchObject({ status: "invalid" });
    expect(errors()).toEqual([[{ message: "Late", path: ["slow", 1, "name"] }], [], []]);
    form.reset();
    const second = form.submit();
    form.reset();
    settleAll();
    expect(await second).toMatchObject({ status: "cancelled" });
    expect(form.get().errors).toEqual({});
  });
});
