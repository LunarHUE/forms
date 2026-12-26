import { describe, expect, it } from "vitest";
import type { FormError } from "../errors.js";
import { createFormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { createTransactionState } from "../internal/transaction.js";
import { placeErrors, type SubmittedErrors } from "./place.js";
import { trackRejected } from "./rejected.js";

type Values = Record<string, string>;

const taken = { message: "Taken" };
const manual = { message: "Manual" };
const issue = { message: "Issue" };

/** A tracked form state with the engine hooks that place and clear a rejection's errors. */
function make(values: Values) {
  const { track, hooks } = trackRejected();
  const form = track(createFormState<Values>(values, Object.is));
  const status = createTransactionState({ status: "idle" });
  const { place, publish } = hooks<Values, FormError, Values, SubmittedErrors<Values>, ReturnType<typeof placeErrors<Values>>, { status: string }>(
    placeErrors,
    form,
    status,
    status.set,
  );
  const reject = (errors: SubmittedErrors<Values>) => place(values, errors);
  const commits: unknown[] = [];
  form.subscribe(({ errors }) => { commits.push(errors); });
  return { form, reject, settle: (next: "rejected" | "succeeded") => { publish({ status: next }); }, commits };
}

describe("placing a rejection's errors", () => {
  it("makes one new error record, however many fields there are", () => {
    const names = Array.from({ length: 50 }, (_, index) => `field${index}`);
    const { form, reject, settle, commits } = make(Object.fromEntries(names.map((name) => [name, ""])));
    const records = new Set<unknown>();
    form.beforeWrite(({ errors }) => { records.add(errors); });
    const placed = reject(Object.fromEntries(names.map((name) => [name, taken])));
    expect(placed).toEqual({ applied: names, unapplied: [] });
    expect(form.get().errors).toEqual(Object.fromEntries(names.map((name) => [name, [taken]])));
    expect(records.size).toBe(1);
    expect(commits).toEqual([form.get().errors]);
    settle("rejected");
    settle("succeeded");
    expect(form.get().errors).toEqual({});
  });

  it("keeps issues and other fields' errors, and replaces the user errors of its own", () => {
    const { form, reject, settle } = make({ title: "", note: "", email: "" });
    form.setErrors("title", [manual]);
    form.setErrors("note", [manual]);
    setIssues(form, "title", [issue]);
    form.setValue("email", "edited");
    expect(reject({ title: taken, email: taken, other: taken })).toEqual({
      applied: ["title"],
      unapplied: [
        { name: "email", reason: "changed", errors: [taken] },
        { name: "other", reason: "unknown", errors: [taken] },
      ],
    });
    expect(form.get().errors).toEqual({ title: [issue, taken], note: [manual] });
    settle("rejected");
    settle("succeeded");
    expect(form.get().errors).toEqual({ title: [issue], note: [manual] });
    expect(form.get().issues).toEqual({ title: [issue] });
  });

  it("leaves the errors and their owners alone when the write is refused", () => {
    const { form, reject, settle, commits } = make({ title: "", note: "" });
    form.setErrors("title", [manual]);
    const before = form.get();
    commits.length = 0;
    const allow = form.beforeWrite(({ errors }) => {
      if (errors.note) throw new Error("refused");
    });
    expect(() => reject({ title: taken, note: taken })).toThrow("refused");
    expect(form.get()).toBe(before);
    expect(commits).toEqual([]);
    allow();
    settle("rejected");
    settle("succeeded");
    expect(form.get().errors).toEqual({ title: [manual] });
  });

  it("keeps its earlier writes and owners when only a nested run rolls it back", () => {
    const { form, reject, settle } = make({ title: "", note: "" });
    reject({ title: taken });
    form.setErrors("note", [manual]);
    form.run(() => {
      expect(() =>
        form.run(() => {
          reject({ note: taken });
          throw new Error("stop");
        }),
      ).toThrow("stop");
    });
    expect(form.get().errors).toEqual({ title: [taken], note: [manual] });
    settle("rejected");
    settle("succeeded");
    expect(form.get().errors).toEqual({ note: [manual] });
  });

  it("commits nothing when no error lands", () => {
    const { form, reject, commits } = make({ title: "" });
    const before = form.get();
    expect(reject({ other: taken, title: [] }).applied).toEqual([]);
    expect(form.get()).toBe(before);
    expect(commits).toEqual([]);
  });

  it("takes any name that the values own, such as __proto__", () => {
    const { form, reject } = make(Object.fromEntries([["__proto__", ""]]));
    reject(Object.fromEntries([["__proto__", taken]]));
    expect(Object.entries(form.get().errors)).toEqual([["__proto__", [taken]]]);
  });
});
