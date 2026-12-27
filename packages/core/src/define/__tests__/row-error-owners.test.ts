import { describe, expect, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import { define } from "../define.js";
import { pipe } from "../pipe.js";
import { withFields } from "../with-fields.js";
import { withRowErrors } from "../with-row-errors.js";
import { withRows } from "../with-rows.js";
import { withReject } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

// A manual error on one row's field leaves the server's errors on the others to the next success.

const taken = { message: "Taken" };
const manual = { message: "Manual" };
const at = (index: number, error: object, name = "name") => ({ ...error, path: ["members", index, name] });

/** Two rows after the server refused the name of the first. The next submits succeed unless `refuse` has errors. */
async function mount() {
  const server: { refuse: object | undefined } = { refuse: { "members.0.name": taken } };
  const { form } = pipe(define, withFields, withRows, withValidation, withReject, withRowErrors)({
    fields: { members: each({ id: field(""), name: field(""), note: field("") }, { keyOf: ({ id }) => id }) },
    defaultValues: { members: [{ id: "a", name: "Ada", note: "" }, { id: "b", name: "Grace", note: "" }] },
    onSubmit: (_, { reject }) => { if (server.refuse) reject(server.refuse); },
  })["~mount"]();
  const rows = form.rows("members");
  const [ada, grace] = rows.get().rows;
  if (!ada || !grace) throw new Error("No rows.");
  expect((await form.submit()).status).toBe("rejected");
  const { refuse } = server;
  server.refuse = undefined;
  return {
    form,
    rows,
    ada,
    first: rows.field(ada, "name"),
    second: rows.field(grace, "name"),
    errors: () => form.field("members").get().errors,
    succeed: async () => { expect((await form.submit()).status).toBe("succeeded"); },
    refuse: async () => {
      server.refuse = refuse;
      expect((await form.submit()).status).toBe("rejected");
      server.refuse = undefined;
    },
  };
}

describe("a success after a rejection and a manual row error", () => {
  it("clears the server's error on another row and keeps the manual one", async () => {
    const { first, second, errors, succeed } = await mount();
    second.setErrors(manual);
    expect(errors()).toEqual([at(0, taken), at(1, manual)]);
    await succeed();
    expect(first.get().errors).toEqual([]);
    expect(errors()).toEqual([at(1, manual)]);
    // It is nobody's but the user's from here on.
    await succeed();
    expect(errors()).toEqual([at(1, manual)]);
  });

  it("tells them apart after both rows moved", async () => {
    const { form, rows, ada, second, errors, succeed } = await mount();
    second.setErrors(manual);
    rows.move(ada, 1);
    form.field("members").setValue([{ id: "a", name: "Ada", note: "" }, { id: "b", name: "Grace", note: "" }]);
    rows.move(ada, 1);
    expect(errors()).toEqual([at(1, taken), at(0, manual)]);
    await succeed();
    expect(errors()).toEqual([at(0, manual)]);
  });

  it("tells them apart within one row", async () => {
    const { rows, ada, errors, succeed } = await mount();
    rows.field(ada, "note").setErrors(manual);
    await succeed();
    expect(errors()).toEqual([at(0, manual, "note")]);
  });

  it("keeps what replaced the server's error on the same field", async () => {
    const { first, errors, succeed } = await mount();
    first.setErrors([taken, manual]);
    await succeed();
    expect(errors()).toEqual([at(0, taken), at(0, manual)]);
  });

  it("clears the server's error after a manual one was taken back", async () => {
    const { second, errors, succeed } = await mount();
    second.setErrors(manual);
    second.setErrors([]);
    await succeed();
    expect(errors()).toEqual([]);
  });

  it("forgets a manual write that rolled back, but not the one before it", async () => {
    const { form, rows, ada, first, second, errors, succeed } = await mount();
    second.setErrors(manual);
    const before = form.get();
    expect(() => form.run(() => {
      form.run(() => { first.setErrors(manual); });
      rows.move(ada, 1);
      throw new Error("undo");
    })).toThrow("undo");
    expect(form.get()).toBe(before);
    await succeed();
    expect(errors()).toEqual([at(1, manual)]);
  });

  it("clears a later rejection of the field that had a manual error", async () => {
    const { first, errors, succeed, refuse } = await mount();
    first.setErrors(manual);
    await refuse();
    expect(errors()).toEqual([at(0, taken)]);
    await succeed();
    expect(errors()).toEqual([]);
  });

  it("keeps all of them when the array's own setErrors wrote them", async () => {
    const { form, second, errors, succeed } = await mount();
    second.setErrors(manual);
    form.field("members").setErrors(errors());
    await succeed();
    expect(errors()).toEqual([at(0, taken), at(1, manual)]);
  });
});

it("keeps a path supplied to the array separate from errors owned by a row", async () => {
  const { form, first, errors } = await mount();
  const arrayError = { ...manual, path: ["members", 0, "name"] };
  form.field("members").setErrors([arrayError]);
  expect(first.get().errors).toEqual([]);
  first.setErrors(taken);
  expect(errors()).toEqual([arrayError, at(0, taken)]);
  first.setErrors([]);
  expect(errors()).toEqual([arrayError]);
});
