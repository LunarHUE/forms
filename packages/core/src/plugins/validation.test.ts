import { describe, expect, it, vi } from "vitest";
import { configOption, define, each, field, pipe, withEngine, withFields, withRows, type ConfigOption, type DefinedForm, type HeadlessForm, type StandardSchemaV1 } from "../index.js";
import { createSubmissionEngine } from "../submission/engine.js";
import {
  type AsyncCheckContext,
  debounceAsync,
  fieldTiming,
  schemaField,
  submitWhen,
  validate,
  validateAsync,
  validateRows,
  validateWhen,
  validateWith,
  withTimedValidation,
  withValidation,
} from "./index.js";

// The steps from this entry on the main entry's `define`, rows and fields.

interface Label extends ConfigOption {
  readonly label?: string;
}

const amount: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) => (Number(value) > 0 ? { value: Number(value) } : { issues: [{ message: "Not a number" }] }),
  },
};
const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const unique = validateRows<{ name: string }>((rows) =>
  rows.flatMap(({ name }, index) => (rows.some((other, at) => at < index && other.name === name) ? [{ message: "Twice", path: [index, "name"] }] : [])));
const lines = field(each({ id: field(""), name: field("", required), count: schemaField(amount, "1") }, { keyOf: ({ id }) => id }), unique);
const custom = (_token: string, { source }: { source: string }) => source === "custom";
const defaultValues = { lines: [{ id: "a", name: "Pen", count: "2" }, { id: "b", name: "Pen", count: "x" }] };
const messages = (errors: readonly { readonly message: string }[]) => errors.map(({ message }) => message);

/** Mounts as the adapters do. */
function mount<Input, Output, Result, Form extends object>(
  definition: DefinedForm<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Form } },
): Form & HeadlessForm<Input, Awaited<Result>> {
  // `define` made the form, which has all of a headless form's members.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Form & HeadlessForm<Input, Awaited<Result>>;
}

describe("withValidation", () => {
  it.each([
    ["define", define],
    ["withEngine", withEngine(createSubmissionEngine)],
  ])("follows `%s` in a pipe, keeps issues on their rows and submits the output", async (_name, start) => {
    const defineChecked = pipe(start, configOption<Label>("label"), withFields, withRows, withValidation);
    const form = mount(defineChecked({ fields: { lines }, defaultValues, label: "Order", onSubmit: (values) => values }));
    const rows = form.rows("lines");
    const [a, b] = rows.get().rows;
    if (!a || !b) throw new Error("No rows.");
    const shown = () => [a, b].map((row) => [messages(rows.field(row, "name").get().errors), messages(rows.field(row, "count").get().errors)]);

    expect(await form.submit()).toMatchObject({ status: "invalid" });
    const refused = [[[], []], [["Twice"], ["Not a number"]]];
    expect(shown()).toEqual(refused);
    rows.move(b, 0);
    expect(shown()).toEqual(refused);
    rows.field(b, "name").setValue("Ink");
    rows.field(b, "count").setValue("3");
    expect(await form.submit()).toMatchObject({
      status: "succeeded",
      result: { lines: [{ id: "b", name: "Ink", count: 3 }, { id: "a", name: "Pen", count: 2 }] },
    });
    expect(shown()).toEqual([[[], []], [[], []]]);
  });

  it("leaves out a field whose conditions are false", async () => {
    const form = mount(pipe(define, withFields, withRows, withValidation)({
      fields: { source: field("default"), token: field("", submitWhen(["source"], custom), validateWhen(["source"], custom), required) },
      onSubmit: (values) => values,
    }));
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { source: "default" } });
    form.field("source").setValue("custom");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
  });
});

describe("withTimedValidation", () => {
  it("checks on edits, reads the fields beside one and tells while a delayed check is pending", async () => {
    vi.useFakeTimers();
    try {
      const asked: string[] = [];
      const free = async (name: string, { signal }: AsyncCheckContext) => {
        if (!signal?.aborted) asked.push(name);
        return name === "taken" ? { message: "Taken" } : undefined;
      };
      const same = validateWith(["name"], (again: string, { name }: { name: string }) => (again === name ? undefined : { message: "Different" }));
      const form = mount(pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({
        fields: { name: field("", validateAsync(free), debounceAsync(300)), again: field("", same), count: schemaField(amount, "1") },
      }));
      const name = form.field("name");
      const again = form.field("again");
      name.setValue("t");
      again.setValue("t");
      expect(again.get().errors).toEqual([]);
      name.setValue("taken");
      expect([name.pending.get(), messages(again.get().errors)]).toEqual([true, ["Different"]]);
      await vi.advanceTimersByTimeAsync(300);
      expect([name.pending.get(), messages(name.get().errors), asked]).toEqual([false, ["Taken"], ["taken"]]);
      expect(form.validate(["count"])).toEqual({ status: "valid", output: { count: 1 } });
    } finally {
      vi.useRealTimers();
    }
  });
});
