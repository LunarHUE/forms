import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { each } from "../fields/each.js";
import { field, validate } from "../fields/field.js";
import { fieldset } from "../fields/fieldset.js";
import { schemaField } from "../fields/schema.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import { submitWhen } from "../validation/conditions.js";
import { debounce } from "../validation/debounce.js";
import { validateWith } from "../validation/dependencies.js";
import { validateAsync } from "../validation/validate-async.js";
import { define } from "./define.js";
import type { Definition } from "./definition.js";
import { fieldTiming } from "./field-timing.js";
import type { HeadlessForm } from "./headless.js";
import { configOption, type ConfigOption } from "./extension.js";
import { pipe } from "./pipe.js";
import { withFields } from "./with-fields.js";
import { withRows } from "./with-rows.js";
import { withSchema } from "./with-schema.js";
import { withReject } from "./with-submission.js";
import { withTimedValidation, withValidation } from "./with-validation.js";
import { merge } from "./merge.js";

// Core has no DOM or node types.
declare function setTimeout(run: () => void, ms: number): unknown;

type Check<Output> = (value: never) => StandardSchemaV1.Result<Output> | Promise<StandardSchemaV1.Result<Output>>;

/** A schema that records what it is given. */
function schemaOf<Input, Output>(check: Check<Output>) {
  const run = vi.fn<(value: unknown) => void>();
  const schema: StandardSchemaV1<Input, Output> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) => {
        run(value);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return check(value as never);
      },
    },
  };
  return Object.assign(schema, { run });
}

const issues = (...found: [message: string, ...path: PropertyKey[]][]) => ({ issues: found.map(([message, ...path]) => ({ message, path })) });
const text = () => schemaOf<string, string>((value: string) => (value ? { value } : issues(["Required"])));
const count = () => schemaOf<string, number>((value: string) => (Number(value) > 0 ? { value: Number(value) } : issues(["Not a number"])));

interface Account {
  name: string;
  password: string;
  again: string;
}
/** Refines the object, once with a path and once without, and renames a key. */
const accountCheck = ({ name, password, again }: Account) => {
  const found: [string, ...PropertyKey[]][] = [];
  if (!name) found.push(["Required", "name"]);
  if (password !== again) found.push(["Different", "again"]);
  if (name && password === name) found.push(["Too easy"]);
  return found.length > 0 ? issues(...found) : { value: { user: name, secret: password } };
};
/** A schema of an account that lists its keys, as a library's does. */
const accountOf = (check: Check<{ user: string; secret: string }>) => Object.assign(schemaOf<Account, { user: string; secret: string }>(check), { keys: ["name", "password", "again"] });
const account = () => accountOf(accountCheck);
/** Reads the keys that a test's schema lists. Standard Schema has none. */
const keysOf = (schema: StandardSchemaV1 & { readonly keys?: readonly string[] }) => schema.keys;
/** `merge` past its types. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const mergeLoose = merge as (schema: unknown, fields?: object) => object;
const empty: Account = { name: "", password: "", again: "" };
const ada: Account = { name: "Ada", password: "x", again: "x" };

const required = validate((value: string) => (value ? undefined : { message: "Missing" }));
const defineForm = pipe(define, withFields, withValidation, withSchema({ keysOf }));
const defineTimed = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })), withSchema({ keysOf }));

/** Mounts as the adapters do. */
function mount<Input, Output, Result, Members extends object>(
  definition: Definition<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Members } },
): Members & Omit<HeadlessForm<Input, Awaited<Result>>, keyof Members> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Members & HeadlessForm<Input, Awaited<Result>>;
}
const messages = (handle: { get(this: void): { readonly errors: readonly { readonly message: string }[] } }) => handle.get().errors.map(({ message }) => message);

/** What JavaScript could pass, past the types. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const defineLoose = (config: object) => defineForm(config as never);
const resolveLoose = (config: object) => () => defineLoose(config).resolve();
const submitLoose = (config: object) => mount(defineLoose(config)).submit();

describe("field with a schema", () => {
  it("is what schemaField makes, and takes steps", () => {
    const schema = count();
    expect(field("1", schema)).toEqual(schemaField(schema, "1"));
    expect(field("1", schema, required)).toMatchObject({ defaultValue: "1", schema, checks: required(field("")).checks });
    // Some libraries' schemas are functions.
    const callable = Object.assign(() => "called", schema);
    expect(field("1", callable)).toEqual(schemaField(callable, "1"));
  });
});

describe("schemas as fields", () => {
  it("takes a map with an override, an extra field and a group", async () => {
    const schemas = { name: text(), age: count(), at: fieldset({ city: text() }) };
    const form = mount(defineForm({
      fields: { ...schemas, name: field("Custom", schemas.name), extra: field("", required) },
      defaultValues: { age: "x", at: { city: "" } },
      onSubmit: (values) => values,
    }));
    expect(form.get().values).toStrictEqual({ name: "Custom", age: "x", at: { city: "" }, extra: "" });
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({
      age: [{ message: "Not a number", path: ["age"] }],
      at: [{ message: "Required", path: ["at", "city"] }],
      extra: [{ message: "Missing", path: ["extra"] }],
    });
    form.field("age").setValue("3");
    form.field("at").setValue({ city: "Oslo" });
    form.field("extra").setValue("yes");
    expect(await form.submit()).toMatchObject({ result: { name: "Custom", age: 3, at: { city: "Oslo" }, extra: "yes" } });
    expect(schemas.age.run.mock.calls).toEqual([["x"], ["3"]]);
  });

  it("reads defaults for each instance, only where nothing else gives one", () => {
    const [name, tags, other] = [text(), schemaOf<string[], string[]>((value: string[]) => ({ value })), text()];
    const defaultOf = vi.fn<(schema: StandardSchemaV1) => { value: unknown } | undefined>((schema) =>
      schema === tags ? { value: [] } : schema === name ? { value: undefined } : undefined);
    const definition = pipe(define, withFields, withValidation, withSchema({ defaultOf }))({
      fields: { name, given: name, own: field("own", name), at: fieldset({ tags }), wrapped: field(schemaField(tags)), other },
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      defaultValues: { given: undefined as never, other: "x" },
    });
    expect(defaultOf).not.toHaveBeenCalled();
    const [first, second] = [definition.resolve().defaultValues, definition.resolve().defaultValues];
    // A default of undefined is one, from either side.
    expect(first).toStrictEqual({ name: undefined, given: undefined, own: "own", at: { tags: [] }, wrapped: [], other: "x" });
    expect(second.at.tags).not.toBe(first.at.tags);
    expect(defaultOf.mock.calls.map(([schema]) => schema)).toEqual([name, tags, tags, name, tags, tags]);
    const missing = pipe(define, withFields, withValidation, withSchema({ defaultOf }))({ fields: { at: fieldset({ other }) } });
    expect(() => missing.resolve()).toThrow('"at.other" has no default.');
  });
});

describe("a schema for the form", () => {
  it("runs refinements once per submit and submits the transformed output", async () => {
    const schema = account();
    const onSubmit = vi.fn<(output: { user: string; secret: string }, context: { readonly input: Account }) => string>((values) => values.user);
    const form = mount(defineForm({ fields: merge(schema), defaultValues: { ...empty, password: "x" }, onSubmit }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ name: [{ message: "Required", path: ["name"] }], again: [{ message: "Different", path: ["again"] }] });
    form.field("name").setValue("x");
    form.field("again").setValue("x");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect([messages(form.field("")), messages(form.field("again"))]).toEqual([["Too easy"], []]);
    form.field("name").setValue("Ada");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Ada" });
    expect(messages(form.field(""))).toEqual([]);
    expect(onSubmit.mock.calls.map(([output, { input }]) => [output, input])).toEqual([[{ user: "Ada", secret: "x" }, ada]]);
    expect(schema.run).toHaveBeenCalledTimes(3);
    // The place of the form's own errors isn't a value.
    expect(form.get().values).toStrictEqual(ada);
  });

  it("keeps extra fields from the schema and adds their output", async () => {
    const schema = account();
    const seats = count();
    const form = mount(defineForm({
      fields: merge(schema, { name: field("Ada", required), terms: field("", required), seats, hidden: field("", submitWhen(["terms"], (_value: string, { terms }: { terms: string }) => terms === "all")) }),
      defaultValues: { password: "x", again: "x", seats: "2" },
      onSubmit: (values) => values,
    }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ terms: [{ message: "Missing", path: ["terms"] }] });
    form.field("terms").setValue("yes");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: { user: "Ada", secret: "x", terms: "yes", seats: 2 } });
    expect(await form.submit()).not.toHaveProperty("result.hidden");
    expect(schema.run).toHaveBeenCalledWith(ada);
    expect([schema.run.mock.calls.length, seats.run.mock.calls.length]).toEqual([3, 3]);
  });

  it("runs before an override's own checks, and puts an unknown path on the form", async () => {
    const schema = Object.assign(
      schemaOf<{ name: string }, { name: string }>(({ name }) => issues(...(name ? [["Bad", "name"] as [string, string]] : []), ["Lost", "renamed", 0])),
      { keys: ["name"] },
    );
    const form = mount(defineForm({ fields: merge(schema, { name: field("x", validate(() => ({ message: "Own" }))) }) }));
    await form.submit();
    expect(messages(form.field("name"))).toEqual(["Bad"]);
    // An issue of the form alone stops no field.
    form.field("name").setValue("");
    await form.submit();
    expect(messages(form.field("name"))).toEqual(["Own"]);
    expect(form.field("").get().errors).toEqual([{ message: "Lost", path: ["", "renamed", 0] }]);
  });

  it("refuses the values for an empty list of issues", async () => {
    const form = mount(defineForm({ fields: merge(schemaOf<{ a: string }, object>(() => ({ issues: [] }))), defaultValues: { a: "" } }));
    expect(await form.submit()).toMatchObject({ status: "invalid" });
  });

  it("starts from its own default, a field's, and then defaultValues, per instance", () => {
    const schema = Object.assign(schemaOf<{ a: string; b?: string; at: { c: string; d: string[] } }, object>(() => ({ value: {} })), { keys: ["a", "b", "at"] });
    const known = withSchema({ keysOf, defaultOf: (_schema: StandardSchemaV1) => ({ value: { a: "schema", b: undefined, at: { c: "schema", d: [] } } }) });
    const defineKnown = pipe(define, withFields, withValidation, known);
    const definition = defineKnown({
      fields: merge(schema, { a: field("field"), at: fieldset({ c: field(required), d: field(validate((_value: string[]) => undefined)) }), more: field("extra") }),
    });
    const first = definition.resolve().defaultValues;
    expect(first).toStrictEqual({ a: "field", b: undefined, at: { c: "schema", d: [] }, more: "extra" });
    expect(definition.resolve().defaultValues.at.d).not.toBe(first.at.d);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const given = defineKnown({ fields: merge(schema, { a: field("field") }), defaultValues: { a: undefined as never, at: { c: "given", d: [] } } });
    expect(given.resolve().defaultValues).toStrictEqual({ a: undefined, b: undefined, at: { c: "given", d: [] } });
  });

  it("uses a scalar default for the extra field and the supplied object for the form", () => {
    const known = withSchema({ keysOf, defaultOf: (_schema: StandardSchemaV1) => ({ value: "extra" }) });
    const definition = pipe(define, withFields, withValidation, known)({
      fields: merge(account(), { note: text() }),
      defaultValues: ada,
    });
    expect(definition.resolve().defaultValues).toStrictEqual({ ...ada, note: "extra" });
  });

  it("throws where the types would have refused", async () => {
    const schema = account();
    const none = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: StandardSchemaV1): { value: unknown } | undefined => undefined }));
    expect(() => none({ fields: merge(schema) }).resolve()).toThrow("no default");
    expect(none({ fields: merge(schema), defaultValues: ada }).resolve().defaultValues).toStrictEqual(ada);
    expect(resolveLoose({ fields: mergeLoose(schema, { name: field("", text()) }), defaultValues: empty })).toThrow('output of "fields.name"');
    expect(resolveLoose({ fields: mergeLoose(schema, { name: text() }), defaultValues: empty })).toThrow('output of "fields.name"');
    expect(resolveLoose({ fields: mergeLoose(schema, { name: each({ a: field("", text()) }) }), defaultValues: empty })).toThrow('output of "fields.name.a"');
    // Neither an extra field nor a key of the output is lost in silence.
    expect(await submitLoose({ fields: mergeLoose(schema, { user: field("") }), defaultValues: ada })).toMatchObject({ status: "failed", error: { message: expect.stringContaining('"user"') } });
    const list = Object.assign(schemaOf<{ a: string }, string[]>(() => ({ value: [] })), { keys: ["a"] });
    expect(await submitLoose({ fields: mergeLoose(list, { b: field("") }), defaultValues: { a: "" } })).toMatchObject({ status: "failed" });
    expect(await submitLoose({ fields: merge(list), defaultValues: { a: "" }, onSubmit: (values: unknown) => values })).toMatchObject({ result: [] });
  });

  it.each([
    ["nothing", undefined],
    ["only some keys", { value: { password: "" } }],
  ])("throws for the handle of a field without a default when defaultOf reads %s", (_name, read) => {
    const known = withSchema({ keysOf, defaultOf: (_schema: StandardSchemaV1): { value: unknown } | undefined => read });
    const config = { fields: merge(account(), { note: field("") })};
    const defaultValues = { again: "", ...read?.value };
    for (const form of [
      mount(pipe(define, withFields, withValidation, known)({ ...config, defaultValues })),
      mount(pipe(define, withFields, withRows, withTimedValidation(fieldTiming()), known)({ ...config, defaultValues })),
    ]) {
      expect(() => form.field("name")).toThrow('The form has no field "name". Give it a default');
      expect([form.field("again").get().value, form.field("note").get().value, form.field("").get().value]).toEqual(["", "", undefined]);
      expect(form.field("again")).toBe(form.field("again"));
    }
    // An override without a default is known to be missing.
    expect(() => pipe(define, withFields, withValidation, known)({ fields: merge(account(), { note: field(""), name: field(required) }), defaultValues }).resolve()).toThrow('"name" has no default.');
    // With all of them it doesn't matter what `defaultOf` reads.
    const complete = mount(pipe(define, withFields, withValidation, known)({ ...config, defaultValues: ada }));
    expect(complete.field("name").get().value).toBe("Ada");
  });

  it("settles as failed when the schema throws or rejects, and cancels on a reset", async () => {
    const failure = new Error("offline");
    let answer: () => ReturnType<Check<{ user: string; secret: string }>> = () => { throw failure; };
    const onSubmit = vi.fn<() => void>();
    const form = mount(defineForm({ fields: merge(accountOf(() => answer())), defaultValues: ada, onSubmit }));
    expect(await form.submit()).toMatchObject({ status: "failed", error: failure });
    answer = () => Promise.reject(failure);
    expect(await form.submit()).toMatchObject({ status: "failed", error: failure });
    answer = () => Promise.resolve(issues(["Late", "name"]));
    const pending = form.submit();
    form.reset();
    expect(await pending).toMatchObject({ status: "cancelled" });
    expect([messages(form.field("name")), onSubmit.mock.calls.length]).toEqual([[], 0]);
  });

  it("submits the output of the values it started with, and drops issues that an edit may have changed", async () => {
    const schema = accountOf((value: Account) => Promise.resolve(accountCheck(value)));
    const form = mount(defineForm({ fields: merge(schema, { note: field("") }), defaultValues: ada, onSubmit: (values) => values }));
    const saved = form.submit();
    form.field("name").setValue("Grace");
    expect(await saved).toMatchObject({ result: { user: "Ada" } });
    form.field("again").setValue("y");
    const kept = form.submit();
    form.field("note").setValue("Not read by the schema");
    await kept;
    expect(messages(form.field("again"))).toEqual(["Different"]);
    const dropped = form.submit();
    form.field("password").setValue("y");
    expect(await dropped).toMatchObject({ status: "cancelled" });
    expect(messages(form.field("again"))).toEqual([]);
  });
});

describe("the schema and extraFields options of earlier versions", () => {
  const fields = { name: field("") };

  it.each([
    ["schema", { schema: account(), fields }],
    ["schema", { schema: account(), defaultValues: empty }],
    ["schema", { schema: account(), fields: merge(account()), defaultValues: empty }],
    ["extraFields", { fields, extraFields: { more: field("", required) } }],
  ])("throws for %s, which would validate nothing", (name, config) => {
    const message = `Use fields: merge(schema, fields), not "${name}".`;
    expect(resolveLoose(config)).toThrow(message);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const callback = (() => config) as never;
    for (const make of [defineForm, defineTimed, withReject(defineForm)]) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const definition = (make as unknown as (config: never) => { readonly "~mount": () => unknown })(callback);
      expect(() => definition["~mount"]()).toThrow(message);
    }
  });

  it("throws where the types miss them, in what a callback returns", () => {
    // TypeScript doesn't look for unknown keys there.
    const definition = defineForm((_props: { id: string }) => ({ schema: account(), fields }));
    expect(() => definition.resolve({ id: "1" })).toThrow('Use fields: merge(schema, fields), not "schema".');
  });

  it("leaves both names to an app's own options", () => {
    interface Own extends ConfigOption {
      readonly schema?: StandardSchemaV1;
    }
    interface Extra extends ConfigOption {
      readonly extraFields?: string;
    }
    const schema = account();
    const named = pipe(define, configOption<Own>("schema"), configOption<Extra>("extraFields"), withFields, withValidation, withSchema());
    expect(named(() => ({ fields, schema, extraFields: "none" })).resolve()).toMatchObject({ schema, extraFields: "none" });
  });
});

const quiet = () => undefined;

describe("a schema for a form with timed checks", () => {
  it("parses once per edit, whichever fields that checks again", async () => {
    const schema = account();
    const form = mount(defineTimed({ fields: merge(schema, { note: field("") }), defaultValues: empty }));
    form.field("password").setValue("x");
    // The other fields haven't had their first check.
    expect(form.get().errors).toEqual({});
    form.field("again").setValue("y");
    expect(messages(form.field("again"))).toEqual(["Different"]);
    schema.run.mockClear();
    form.field("password").setValue("y");
    expect([messages(form.field("again")), schema.run.mock.calls.length]).toEqual([[], 1]);
    form.field("note").setValue("n");
    expect(schema.run).toHaveBeenCalledTimes(1);
    form.field("name").setValue("y");
    // The form's own errors show after a submit, and then follow the edits.
    expect(messages(form.field(""))).toEqual([]);
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(messages(form.field(""))).toEqual(["Too easy"]);
    schema.run.mockClear();
    form.field("name").setValue("Ada");
    expect([form.get().errors, schema.run.mock.calls.length]).toEqual([{}, 1]);
  });

  it("places a reused answer anew on each edit and only notifies for changed paths", () => {
    const path = ["again", "first"];
    const answer = { issues: [{ message: "Bad", path }] };
    const schema = schemaOf<Account, Account>(() => answer);
    const form = mount(defineTimed({ fields: merge(schema), defaultValues: empty }));
    expect(form.validate()).toMatchObject({ status: "invalid" });
    const again = form.field("again");
    const before = again.get().errors;
    const heard = vi.fn<() => void>();
    again.subscribe(heard);
    form.field("name").setValue("one");
    expect(again.get().errors).toBe(before);
    expect(heard).not.toHaveBeenCalled();
    path[1] = "second";
    form.field("name").setValue("two");
    expect(again.get().errors).toEqual([{ message: "Bad", path: ["again", "second"] }]);
    expect(heard).toHaveBeenCalledTimes(1);
    path[0] = "password";
    form.field("name").setValue("three");
    expect(again.get().errors).toEqual([]);
    expect(messages(form.field("password"))).toEqual(["Bad"]);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("keeps a reentrant edit's issues and restores them on rollback", () => {
    let edit: () => void;
    const schema = schemaOf<Account, Account>((value: Account) => {
      if (value.name === "outer") edit();
      return issues([value.name, "again"]);
    });
    const form = mount(defineTimed({ fields: merge(schema), defaultValues: ada }));
    expect(form.validate()).toMatchObject({ status: "invalid" });
    edit = () => { form.field("name").setValue("inner"); };
    form.field("name").setValue("outer");
    expect(messages(form.field("again"))).toEqual(["inner"]);
    expect(() => form.run(() => {
      form.field("name").setValue("temporary");
      expect(messages(form.field("again"))).toEqual(["temporary"]);
      throw new Error("undo");
    })).toThrow("undo");
    expect(messages(form.field("again"))).toEqual(["inner"]);
  });

  it("validates some fields without an output, and all with one", () => {
    const schema = account();
    const form = mount(defineTimed({ fields: merge(schema, { note: field("n") }), defaultValues: { ...ada, again: "y" } }));
    expect(form.validate(["name", "note"])).toEqual({ status: "valid", output: undefined });
    expect(form.validate(["again"])).toMatchObject({ status: "invalid", issues: [{ path: ["again"] }] });
    expect(messages(form.field("again"))).toEqual(["Different"]);
    form.field("again").setValue("x");
    expect(form.validate()).toEqual({ status: "valid", output: { user: "Ada", secret: "x", note: "n" } });
  });

  it("doesn't ask again about a field for an edit it doesn't read", async () => {
    vi.useFakeTimers();
    try {
      const asked: string[] = [];
      const free = validateAsync(async (name: string) => {
        asked.push(name);
        return name === "taken" ? { message: "Taken" } : undefined;
      });
      const longer = vi.fn<(again: string, values: { password: string }) => undefined>();
      const form = mount(defineTimed({
        fields: merge(account(), { name: field("", debounce(100, free)), again: field("", validateWith(["password"], longer)) }),
        defaultValues: { password: "" },
      }));
      form.field("name").setValue("taken");
      await vi.advanceTimersByTimeAsync(100);
      form.field("again").setValue("y");
      longer.mockClear();
      form.field("password").setValue("x");
      // It has an answer for this name, and the schema refused the other field before its check.
      expect([asked, form.field("name").pending.get(), longer.mock.calls.length]).toEqual([["taken"], false, 0]);
      expect([messages(form.field("name")), messages(form.field("again"))]).toEqual([["Taken"], ["Different"]]);
      form.field("name").setValue("Ada");
      await vi.advanceTimersByTimeAsync(100);
      expect([asked, messages(form.field("name"))]).toEqual([["taken", "Ada"], []]);
      await form.submit();
      expect(asked).toEqual(["taken", "Ada", "Ada"]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("with an unrelated edit before a check has its answer", () => {
    const asked: string[] = [];
    /** `reply` decides what the check does once it is aborted. */
    const make = (reply: () => undefined, ms: number) => {
      const free = validateAsync(async (name: string, { signal }) => {
        asked.push(name);
        await new Promise<void>((resolve) => { setTimeout(resolve, ms); });
        if (signal?.aborted) return reply();
        return name === "taken" ? { message: "Taken" } : undefined;
      });
      return mount(defineTimed({
        fields: merge(account(), { name: field("", debounce(300, free)), note: field(""), code: field("", debounce(300, free)) }),
        defaultValues: { password: "", again: "" },
      }));
    };

    beforeEach(() => {
      vi.useFakeTimers();
      asked.length = 0;
    });
    afterEach(() => { vi.useRealTimers(); });

    it.each([
      ["during the delay", 50, 0, quiet],
      ["while the check runs", 350, 200, quiet],
      ["while a check that throws once aborted runs", 350, 200, () => { throw new Error("aborted"); }],
    ])("asks again after two of them %s", async (_name, wait, ms, reply) => {
      const form = make(reply, ms);
      form.field("name").setValue("taken");
      for (const value of ["1", "2", "3"]) {
        // The aborted check settles between the edits.
        await vi.advanceTimersByTimeAsync(wait);
        form.field("password").setValue(value);
        expect(form.field("name").pending.get()).toBe(true);
      }
      await vi.advanceTimersByTimeAsync(600);
      expect([messages(form.field("name")), form.field("name").pending.get(), asked[asked.length - 1]]).toEqual([["Taken"], false, "taken"]);
      const before = asked.length;
      form.field("password").setValue("4");
      expect([messages(form.field("name")), asked.length]).toEqual([["Taken"], before]);
    });

    it("keeps the answer of the field whose check wasn't aborted", async () => {
      const form = make(quiet, 100);
      // The schema refuses an empty name.
      form.field("name").setValue("Ada");
      const all = form.validate(["name", "code"]);
      // Only the check of `name` is aborted.
      form.field("name").setValue("taken");
      await vi.advanceTimersByTimeAsync(400);
      expect(await all).toEqual({ status: "cancelled" });
      form.field("password").setValue("1");
      form.field("password").setValue("2");
      expect([messages(form.field("name")), asked]).toEqual([["Taken"], ["Ada", "", "taken"]]);
    });

    it("checks at once when it is blurred, and after a cancelled validate", async () => {
      const form = make(quiet, 0);
      form.field("name").setValue("taken");
      for (const value of ["1", "2"]) {
        await vi.advanceTimersByTimeAsync(50);
        form.field("password").setValue(value);
      }
      form.field("name").handleBlur();
      await vi.advanceTimersByTimeAsync(0);
      expect(messages(form.field("name"))).toEqual(["Taken"]);
      const cancelled = form.validate(["name"]);
      form.field("password").setValue("3");
      await vi.advanceTimersByTimeAsync(400);
      expect([await cancelled, messages(form.field("name"))]).toEqual([{ status: "cancelled" }, ["Taken"]]);
    });

    it("still refuses the value in a submit", async () => {
      const form = make(quiet, 0);
      form.field("name").setValue("taken");
      for (const value of ["1", "1x"]) {
        await vi.advanceTimersByTimeAsync(50);
        form.field("password").setValue(value);
      }
      const submitted = form.submit();
      await vi.advanceTimersByTimeAsync(400);
      expect([(await submitted).status, messages(form.field("name"))]).toEqual(["invalid", ["Taken"]]);
    });
  });

  describe("as the first step of its fields", () => {
    interface Team { readonly name: string; readonly members: { readonly email: string }[] }
    const calls: string[] = [];
    const seen = (where: string) => validate((value: unknown) => { calls.push(`${where} ${JSON.stringify(value)}`); });
    /** Refuses every empty string where it is. */
    const check = (value: Team) => {
      const found: [string, ...PropertyKey[]][] = [
        ...(value.name ? [] : [["Empty", "name"] as [string, string]]),
        ...value.members.flatMap(({ email }, index) => (email ? [] : [["Empty", "members", index, "email"] as [string, ...PropertyKey[]]])),
      ];
      return found.length > 0 ? issues(...found) : { value };
    };
    const members = field(each({ email: field("", seen("email")) }), seen("members"));
    const make = (schema: StandardSchemaV1<Team, Team>) => mount(pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })), withSchema({ keysOf: () => ["name", "members"] }))({
      fields: merge(schema, { name: field("", seen("name")), members, note: field("", seen("note")) }),
      defaultValues: { members: [{ email: "" }, { email: "b" }] },
    }));
    beforeEach(() => { calls.length = 0; });

    it("stops only the fields it refused, down to one row's", async () => {
      const form = make(schemaOf<Team, Team>(check));
      expect(await form.submit()).toMatchObject({ status: "invalid" });
      expect(calls).toEqual(['members [{"email":""},{"email":"b"}]', 'email "b"', 'note ""']);
    });

    it("lets the checks wait for an asynchronous one, and starts none for an edit that is replaced", async () => {
      const waiting: (() => void)[] = [];
      const form = make(schemaOf<Team, Team>((value: Team) => new Promise((resolve) => waiting.push(() => { resolve(check(value)); }))));
      form.field("name").setValue("a");
      form.field("name").setValue("ab");
      expect(calls).toEqual([]);
      for (const answer of waiting) answer();
      await vi.waitFor(() => { expect(form.field("name").pending.get()).toBe(false); });
      expect(calls).toEqual(['name "ab"']);
    });

    it("leaves only the extra fields' checks when it throws", async () => {
      const form = make(schemaOf<Team, Team>(() => { throw new Error("broken"); }));
      expect(await form.submit()).toMatchObject({ status: "failed" });
      expect(calls).toEqual(['note ""']);
    });
  });

  it("lets only the latest answer of an asynchronous schema write", async () => {
    const waiting: (() => void)[] = [];
    const schema = accountOf(
      (value: Account) => new Promise((resolve) => waiting.push(() => { resolve(accountCheck(value)); })),
    );
    const form = mount(defineTimed({ fields: merge(schema), defaultValues: { ...ada, name: "" } }));
    form.field("again").setValue("y");
    form.field("password").setValue("y");
    expect([waiting.length, form.field("again").pending.get()]).toEqual([2, true]);
    waiting[1]?.();
    await vi.waitFor(() => { expect(form.field("again").pending.get()).toBe(false); });
    waiting[0]?.();
    await Promise.resolve();
    expect(form.get().errors).toEqual({});
  });

  it("reports what the schema throws and keeps the issues", () => {
    let failure: Error | undefined;
    const onFailure = vi.fn<(failures: readonly unknown[]) => void>();
    const schema = accountOf((value: Account) => {
      if (failure) throw failure;
      return accountCheck(value);
    });
    const form = mount(pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input", onFailure })), withSchema())({ fields: merge(schema), defaultValues: empty }));
    form.field("again").setValue("y");
    failure = new Error("broken");
    form.field("again").setValue("z");
    expect(messages(form.field("again"))).toEqual(["Different"]);
    expect(onFailure.mock.calls).toEqual([[[{ path: [], cause: failure }]]]);
  });
});

const tagsSchema = () => schemaOf<{ tags: { id: string; text: string }[] }, { tags: string[] }>(({ tags }: { tags: { text: string }[] }) => {
  const found = tags.flatMap(({ text: value }, index): [string, ...PropertyKey[]][] => (value ? [] : [["Required", "tags", index, "text"]]));
  return found.length > 0 ? issues(...found) : { value: { tags: tags.map((tag) => tag.text) } };
});

describe("rows", () => {
  const fields = { tags: each({ id: field(""), text: field("") }, { keyOf: ({ id }) => id }) };
  const defaultValues = { tags: [{ id: "a", text: "" }, { id: "b", text: "b" }] };

  it("gives the schema's issues to an override's rows, which they follow", async () => {
    const form = mount(pipe(define, withFields, withRows, withValidation, withSchema())({ fields: merge(tagsSchema(), { ...fields }), defaultValues, onSubmit: (values) => values }));
    await form.submit();
    const rows = form.rows("tags");
    const [a] = rows.get().rows;
    if (!a) throw new Error("No row.");
    expect(messages(rows.field(a, "text"))).toEqual(["Required"]);
    rows.move(a, 1);
    expect(rows.field(a, "text").get().errors).toEqual([{ message: "Required", path: ["tags", 1, "text"] }]);
    rows.field(a, "text").setValue("a");
    expect(await form.submit()).toMatchObject({ result: { tags: ["b", "a"] } });
  });

  it("aren't needed to validate an array", async () => {
    const form = mount(pipe(define, withFields, withValidation)({ fields: { tags: each({ text: field("", required) }) }, defaultValues: { tags: [{ text: "" }] } }));
    expect(form).not.toHaveProperty("rows");
    expect(await form.submit()).toMatchObject({ status: "invalid" });
    expect(form.get().errors).toEqual({ tags: [{ message: "Missing", path: ["tags", 0, "text"] }] });
  });
});
