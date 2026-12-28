import { describe, expect, it } from "vitest";
import { deferred } from "../fixtures/deferred.js";
import type { RowErrorPlacement } from "../../submission/place-rows.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset } from "../../fields/fieldset.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { webSubmit } from "../../submission/web.js";
import { define } from "../define.js";
import { withFeatures, withHistory, withPersist } from "../feature-steps.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withRowErrors } from "../with-row-errors.js";
import { withSchema } from "../with-schema.js";
import { withReject, withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";
import { merge } from "../merge.js";

// The submission steps on the public `define`, mounted as the adapters do.

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}
const saves = withSubmission<SaveArguments>();
const submitDefaults: SaveArguments = { action: "draft", notify: false };
const taken = { message: "Taken" };
const required = validate((value: string) => (value ? undefined : { message: "Required" }));
const members = each({ id: field(""), name: field("", required) }, { keyOf: ({ id }) => id });
const start = { members: [{ id: "a", name: "Ada" }] };
const count: StandardSchemaV1<string, number> = {
  "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: Number(value) }) },
};

describe("withSubmission on define", () => {
  it("gives each instance its own arguments, props and reject", async () => {
    const post = pipe(define, saves)(({ action }: { action: "draft" | "publish" }) => ({
      defaultValues: { title: "Hi" },
      submitDefaults: { action, notify: false },
      onSubmit: (values, { intent, props, reject }) => {
        if (intent.notify) reject({ title: taken });
        return `${props.action} ${intent.action} ${values.title}`;
      },
    }));
    const { form } = post["~mount"]({ action: "draft" });
    const other = post["~mount"]({ action: "publish" }).form;
    expect(await form.submit({ action: "publish" })).toEqual({ status: "succeeded", intent: { action: "publish", notify: false }, result: "draft publish Hi" });
    expect(await other.submit()).toMatchObject({ result: "publish publish Hi" });
    expect(await form.submit({ notify: true })).toMatchObject({ status: "rejected" });
    expect(form.field("title").get().errors).toEqual([taken]);
    expect(other.field("title").get().errors).toEqual([]);
    // The next success clears what `reject` wrote.
    await form.submit();
    expect(form.field("title").get().errors).toEqual([]);
  });

  it("keeps rows and the checks' output", async () => {
    const team = pipe(define, withFields, withRows, withValidation, saves)({
      fields: { members, title: field("Team") },
      defaultValues: start,
      submitDefaults,
      onSubmit: (values, { intent, reject }) => {
        if (intent.notify) reject({ title: taken });
        return values.members.map(({ name }) => name).join();
      },
    });
    const { form } = team["~mount"]();
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    rows.field(ada, "name").setValue("");
    expect((await form.submit()).status).toBe("invalid");
    expect(rows.field(ada, "name").get().errors).toMatchObject([{ message: "Required" }]);
    rows.field(ada, "name").setValue("Grace");
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Grace" });
    expect((await form.submit({ notify: true })).status).toBe("rejected");
    expect(form.field("title").get().errors).toEqual([taken]);
  });

  it("keeps timed checks, and a schema for the form", async () => {
    const schema: StandardSchemaV1<{ nights: string }, { nights: number }> = {
      "~standard": {
        version: 1,
        vendor: "test",
        validate: (value) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const nights = Number((value as { nights: string }).nights);
          return nights > 0 ? { value: { nights } } : { issues: [{ message: "Too few", path: ["nights"] }] };
        },
      },
    };
    const booking = pipe(define, withFields, withTimedValidation(fieldTiming()), withSchema(), saves)({
      fields: merge(schema),
      defaultValues: { nights: "1" },
      submitDefaults,
      onSubmit: (values, { input, intent }) => [values.nights, input.nights, intent.action],
    });
    const { form } = booking["~mount"]();
    expect(await form.submit({ action: "publish" })).toMatchObject({ result: [1, "1", "publish"] });
    form.field("nights").setValue("0");
    form.field("nights").handleBlur();
    expect((await form.submit()).status).toBe("invalid");
    expect(form.field("nights").get().errors).toMatchObject([{ message: "Too few" }]);
  });

  it("works with schemas as fields, features and submit buttons", async () => {
    const booking = withFeatures(
      pipe(define, withFields, withValidation, withSchema(), saves)({
        fields: { nights: count },
        defaultValues: { nights: "2" },
        onSubmit: (values, { intent }) => values.nights + (intent.notify ? 1 : 0),
      }),
      withHistory(),
      withPersist({ key: "booking", storage: { getItem: () => null, setItem() {}, removeItem() {} } }),
    );
    const { form, connect } = booking["~mount"]();
    connect();
    form.field("nights").setValue("3");
    form.history.undo();
    const { handleSubmit, submitProps } = webSubmit(form, { fallback: submitDefaults });
    const button = {};
    submitProps({ action: "publish", notify: true }).ref(button);
    const target = {};
    handleSubmit({ target, currentTarget: target, submitter: button, preventDefault() {} });
    await new Promise<void>((done) => { form.status.subscribe(({ status }) => { if (status === "succeeded") done(); }); });
    expect(form.status.get()).toEqual({ status: "succeeded", intent: { action: "publish", notify: true }, result: 3 });
  });

  it("refuses submissions while disconnected", async () => {
    const { form, connect, disconnect } = pipe(define, withReject)({ defaultValues: { title: "" }, onSubmit: () => 1 })["~mount"]();
    disconnect();
    expect(await form.submit()).toEqual({ status: "cancelled", intent: undefined });
    connect();
    expect(await form.submit()).toMatchObject({ status: "succeeded", result: 1 });
  });
});

describe("withRowErrors on define", () => {
  it("follows a keyed cell before and after rejection and clears it on success", async () => {
    const a = { id: "a", name: "Ada" };
    let applied: RowErrorPlacement["applied"] | undefined;
    const pending = deferred<void>();
    const started = deferred<void>();
    const b = { id: "b", name: "Grace" };
    const definition = pipe(define, withFields, withRows, withValidation, saves, withRowErrors)({
      fields: { members },
      defaultValues: { members: [a, b] },
      submitDefaults,
      onSubmit: async (_, { intent, reject }) => {
        if (intent.notify) {
          started.resolve();
          await pending.promise;
          applied = reject({ "members.0.name": taken })?.applied;
        }
      },
    });
    const { form } = definition["~mount"]();
    const rows = form.rows("members");
    const [ada] = rows.get().rows;
    if (!ada) throw new Error("No row.");
    const cell = rows.field(ada, "name");
    const submission = form.submit({ notify: true });
    await started.promise;
    form.field("members").setValue([b, a]);
    pending.resolve();
    expect((await submission).status).toBe("rejected");
    expect(applied).toEqual([{ name: "members.0.name", path: ["members", 1, "name"] }]);
    expect(cell.get().errors).toEqual([{ ...taken, path: ["members", 1, "name"] }]);
    form.field("members").setValue([a, b]);
    expect(cell.get().errors).toEqual([{ ...taken, path: ["members", 0, "name"] }]);
    expect((await form.submit()).status).toBe("succeeded");
    expect(cell.get().errors).toEqual([]);
  });
});

it("keeps group errors through sibling edits and skips stale or missing rows", async () => {
  const team = pipe(define, withFields, withValidation, withReject, withRowErrors)({
    fields: { members, owner: fieldset({ name: field(""), email: field("") }) },
    defaultValues: { members: [...start.members, { id: "b", name: "Grace" }] },
    onSubmit: (_, { reject }) => {
      form.field("members").setValue([{ id: "a", name: "Edited" }]);
      expect(reject({ "members.0.name": taken, "members.1.name": taken, "owner.email": taken })?.unapplied)
        .toMatchObject([{ reason: "changed" }, { reason: "removed" }]);
    },
  });
  const { form } = withFeatures(team, withHistory())["~mount"]();
  expect((await form.submit()).status).toBe("rejected");
  const owner = form.field("owner");
  owner.setValue({ name: "Ada", email: "" });
  expect(owner.get().errors).toEqual([{ ...taken, path: ["owner", "email"] }]);
  owner.setValue({ name: "Ada", email: "new" });
  expect(owner.get().errors).toEqual([]);
});

it("keeps the rest of a nested path when a keyed group moves", async () => {
  const fields = { people: each({ id: field(""), address: fieldset({ city: field(""), zip: field("") }) }, { keyOf: (row) => row.id }) };
  const a = { id: "a", address: { city: "London", zip: "" } };
  const b = { ...a, id: "b" };
  const { form } = pipe(define, withFields, withRows, withReject, withRowErrors)({
    fields,
    defaultValues: { people: [a, b] },
    onSubmit: (_, { reject }) => { reject({ "people.0.address.zip": taken }); },
  })["~mount"]();
  await form.submit();
  const people = form.field("people");
  people.setValue([b, { ...a, address: { city: "Paris", zip: "" } }]);
  expect(people.get().errors).toEqual([{ ...taken, path: ["people", 1, "address", "zip"] }]);
  people.setValue([b, { ...a, address: { city: "Paris", zip: "75001" } }]);
  expect(people.get().errors).toEqual([]);
});
