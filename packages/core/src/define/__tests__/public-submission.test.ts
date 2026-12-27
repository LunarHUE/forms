import { describe, expect, it } from "vitest";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { webSubmit } from "../../submission/web.js";
import { define } from "../define.js";
import { withFeatures, withHistory, withPersist } from "../feature-steps.js";
import { fieldTiming } from "../field-timing.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRows } from "../with-rows.js";
import { withSchema } from "../with-schema.js";
import { withReject, withSubmission } from "../with-submission.js";
import { withTimedValidation, withValidation } from "../with-validation.js";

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
      schema,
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
    const { formProps, submitProps } = webSubmit(form, { fallback: submitDefaults });
    const button = {};
    submitProps({ action: "publish", notify: true }).ref(button);
    const target = {};
    formProps.onSubmit({ target, currentTarget: target, submitter: button, preventDefault() {} });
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
