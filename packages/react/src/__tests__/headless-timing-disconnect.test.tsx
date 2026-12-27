import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows, type RowsForm } from "../../../core/src/define/field-rows.js";
import { fieldTiming, type Timed, type TimedHandle } from "../../../core/src/define/field-timing.js";
import type { MountedForm } from "../../../core/src/define/headless.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { type FieldsetError, withOutput } from "../../../core/src/define/with-output.js";
import { each } from "../../../core/src/fields/each.js";
import { field, validate } from "../../../core/src/fields/field.js";
import type { FieldsetInput } from "../../../core/src/fields/fieldset.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { debounceAsync } from "../../../core/src/validation/debounce-async.js";
import type { FieldsetFailure } from "../../../core/src/validation/fieldset.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { useFieldPending } from "../index.js";
import { useFieldsForm, useFieldState } from "./headless.js";

// The timed checks of `mountFields`, stopped and started by React's effects.
// Testing Library renders everything here under StrictMode.

/** One call of a check. It ignores its signal and settles by hand, like a request that can't be stopped. */
interface Call {
  readonly value: string;
  readonly signal: { readonly aborted: boolean } | undefined;
  readonly done: (message?: string) => void;
  readonly fail: (error: unknown) => void;
}

const calls: Call[] = [];
const onAbort = vi.fn<(value: string) => void>();
const onFailure = vi.fn<(failures: readonly FieldsetFailure[]) => void>();
const onSubmit = vi.fn<(values: { name: string; code: string }) => Promise<string>>();

const ask = validateAsync(
  (value: string, { signal }) =>
    new Promise<{ message: string } | undefined>((resolve, reject) => {
      calls.push({ value, signal, done: (message) => resolve(message ? { message } : undefined), fail: reject });
      signal?.addEventListener("abort", () => onAbort(value));
    }),
);
const fields = {
  name: field("", validate((value: string) => (value ? undefined : { message: "Required" })), ask),
  code: field("", ask, debounceAsync(300)),
};
type Fields = typeof fields;
type SignupForm = Timed<Fields, MountedForm<FieldsetInput<Fields>, string, FieldsetError>>["form"];

const definition = pipe(defineForm, withFields, withOutput)({ fields, onSubmit });
const onInput = fieldTiming({ on: "input", onFailure });
const onBlur = fieldTiming({ onFailure });
let form: SignupForm;

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  for (const mock of [onAbort, onFailure, onSubmit]) mock.mockReset();
  onSubmit.mockResolvedValue("saved");
});
afterEach(() => {
  vi.useRealTimers();
});

/** Hands what `Signup` mounted to the tests. */
function expose(mounted: SignupForm) {
  form = mounted;
}

function TextField({ handle }: { readonly handle: TimedHandle<string> }) {
  const { value, errors } = useFieldState(handle);
  const pending = useFieldPending(handle);
  return (
    <input
      aria-label={handle.key}
      data-errors={errors.map(({ message }) => message).join(", ")}
      data-pending={pending}
      value={value}
      onChange={(event) => handle.setValue(event.target.value)}
      onBlur={() => handle.handleBlur()}
    />
  );
}

interface SignupProps {
  readonly timing?: typeof onInput;
  /** Checks the name in an effect, as a form that must resume its checks does. */
  readonly auto?: boolean;
}

function Signup(props: SignupProps) {
  const timing = props.timing ?? onInput;
  const auto = props.auto ?? false;
  const mounted = useFieldsForm({ definition, engine: createSubmissionEngine, timing });
  useEffect(() => expose(mounted), [mounted]);
  useEffect(() => {
    if (auto) void mounted.validate(["name"]);
  }, [mounted, auto]);
  return (
    <>
      <TextField handle={mounted.field("name")} />
      <TextField handle={mounted.field("code")} />
    </>
  );
}

const teamFields = { members: each({ id: field(0), email: field("", ask, debounceAsync(300)) }, { keyOf: ({ id }) => id }) };
type TeamForm = Timed<typeof teamFields, RowsForm<typeof teamFields, undefined>>["form"];
const team = pipe(defineForm, withFields, withOutput)({
  fields: teamFields,
  defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
});
let teamForm: TeamForm;

function exposeTeam(mounted: TeamForm) {
  teamForm = mounted;
}

/** Its checks cover the whole array, so an edit of one row asks about every row. */
function Team() {
  const mounted = useFieldsForm({ definition: team, engine: createSubmissionEngine, rows: fieldRows(), timing: onInput });
  useEffect(() => exposeTeam(mounted), [mounted]);
  return null;
}

const page = (mode: "visible" | "hidden", props: SignupProps = {}) => <Activity mode={mode}><Signup {...props} /></Activity>;
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
/** The value, errors and pending state on screen. */
const shown = (name: string) => [input(name).value, input(name).dataset["errors"], input(name).dataset["pending"]];
const asked = () => calls.map(({ value }) => value);
const live = () => calls.filter(({ signal }) => !signal?.aborted).map(({ value }) => value);
const abortedValues = () => onAbort.mock.calls.map(([value]) => value);
const pending = () => [form.field("name").pending.get(), form.field("code").pending.get()];

/** Lets `ms` pass, then runs the promise callbacks. */
const pass = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Settles the calls in `which`. */
async function answer(which: readonly Call[], message?: string) {
  for (const { done } of which) done(message);
  await pass();
}

/** Disconnects in the middle of a transaction, which then rolls back. */
const rollBack = (disconnect: () => void, inside: () => void) => {
  expect(() => form.run(() => {
    form.field("name").setValue("lost");
    disconnect();
    inside();
    throw new Error("undo");
  })).toThrow("undo");
};

describe("an unmount", () => {
  it("cancels running and delayed checks once, and nothing can start another", async () => {
    const { unmount } = render(<Signup />);
    type("name", "a");
    type("code", "1");
    expect(pending()).toEqual([true, true]);
    expect(vi.getTimerCount()).toBe(1);
    const onForm = vi.fn<() => void>();
    const onPending = vi.fn<() => void>();
    form.field("name").pending.subscribe(onPending);
    // What an abort listener writes is kept, but not checked.
    onAbort.mockImplementation(() => {
      form.field("code").setValue("2");
      form.subscribe(onForm);
    });

    unmount();
    expect(abortedValues()).toEqual(["a"]);
    expect(pending()).toEqual([false, false]);
    expect(onPending).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(form.get().values).toEqual({ name: "a", code: "2" });

    await answer(calls, "Taken");
    await pass(1000);
    expect(onForm).not.toHaveBeenCalled();
    form.field("name").setValue("");
    form.field("name").handleBlur();
    expect(form.get()).toMatchObject({ values: { name: "" }, touched: { name: true }, errors: {} });
    expect(form.validate(["code"])).toEqual({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    await pass(1000);
    expect(asked()).toEqual(["a"]);
    expect(abortedValues()).toEqual(["a"]);
  });

  it("drops a late failure, and settles `validate` as cancelled", async () => {
    const { unmount } = render(<Signup />);
    type("name", "a");
    let code: unknown;
    act(() => { code = form.validate(["code"]); });
    unmount();
    for (const { fail } of calls) fail(new Error("offline"));
    await pass();
    expect(asked()).toEqual(["a", ""]);
    expect(await code).toEqual({ status: "cancelled" });
    expect(onFailure).not.toHaveBeenCalled();
    expect(form.get().errors).toEqual({});
  });

  it("cancels the submission and the check it found", async () => {
    const { unmount } = render(<Signup />);
    type("name", "a");
    const submitted = form.submit();
    expect(asked()).toEqual(["a", "a", ""]);
    unmount();
    expect(await submitted).toMatchObject({ status: "cancelled" });
    expect(live()).toEqual([]);
    expect(pending()).toEqual([false, false]);
    await answer(calls, "Taken");
    expect(form.get().errors).toEqual({});
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("still cancels the submission when a pending listener throws", async () => {
    const { unmount } = render(<Signup />);
    type("name", "a");
    const submitted = form.submit();
    form.field("name").pending.subscribe(() => { throw new Error("stop"); });
    expect(unmount).toThrow("stop");
    expect(live()).toEqual([]);
    expect(await submitted).toMatchObject({ status: "cancelled" });
  });
});

describe("a disconnect inside a form.run that throws", () => {
  it("cancels the earlier checks for good on unmount", async () => {
    const { unmount } = render(<Signup />);
    type("name", "a");
    type("code", "1");
    const submitted = form.submit();
    const onForm = vi.fn<() => void>();
    form.subscribe(onForm);
    rollBack(unmount, () => {
      // At once, and not only when the run ends.
      expect(live()).toEqual([]);
      expect(pending()).toEqual([false, false]);
      expect(vi.getTimerCount()).toBe(0);
    });
    expect(pending()).toEqual([false, false]);
    expect(form.get().values).toEqual({ name: "a", code: "1" });

    const before = calls.length;
    await answer(calls.slice(0, 1), "Taken");
    for (const { fail } of calls.slice(1)) fail(new Error("offline"));
    await pass(1000);
    expect(calls).toHaveLength(before);
    expect(await submitted).toMatchObject({ status: "cancelled" });
    expect(form.get().errors).toEqual({});
    expect(onForm).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("leaves a hidden form that checks again once shown", async () => {
    const { rerender } = render(page("visible"));
    type("name", "a");
    rollBack(() => rerender(page("hidden")), () => { expect(live()).toEqual([]); });
    rerender(page("visible"));
    expect(shown("name")).toEqual(["a", "", "false"]);
    const before = calls.length;
    await answer(calls, "Old");
    expect(shown("name")).toEqual(["a", "", "false"]);

    type("name", "ab");
    expect(live()).toEqual(["ab"]);
    await answer(calls.slice(before), "New");
    expect(shown("name")).toEqual(["ab", "New", "false"]);
  });
});

describe("rows with timed checks", () => {
  it("cancel on a disconnect, keep the rows and check them again after it", async () => {
    const { rerender } = render(<Activity><Team /></Activity>);
    const rows = teamForm.rows("members");
    const members = teamForm.field("members");
    const [first, second] = rows.get().rows;
    if (!first || !second) throw new Error("A row is missing.");
    rows.set(first, { id: 1, email: "aa" });
    await pass(300);
    expect(asked()).toEqual(["aa", "b"]);
    // This edit is still in its delay when the form is hidden, with a timer for each row.
    rows.set(second, { id: 2, email: "bb" });
    expect([members.pending.get(), vi.getTimerCount()]).toEqual([true, 2]);

    rerender(<Activity mode="hidden"><Team /></Activity>);
    expect([members.pending.get(), vi.getTimerCount(), live()]).toEqual([false, 0, []]);
    rows.move(second, 0);
    await answer(calls, "Old");
    await pass(1000);
    expect(asked()).toEqual(["aa", "b"]);
    expect(members.get().errors).toEqual([]);

    rerender(<Activity><Team /></Activity>);
    expect(rows.get().rows).toEqual([second, first]);
    expect(rows.get().rows[0]).toBe(second);
    expect(members.get().value).toEqual([{ id: 2, email: "bb" }, { id: 1, email: "aa" }]);
    rows.set(second, { id: 2, email: "bbb" });
    await pass(300);
    expect(asked()).toEqual(["aa", "b", "bbb", "aa"]);
    await answer(calls.slice(2, 3), "Taken");
    await answer(calls.slice(3));
    expect(members.pending.get()).toBe(false);
    expect(members.get().errors).toMatchObject([{ message: "Taken", path: ["members", 0, "email"] }]);
  });
});

describe("an Activity", () => {
  it("cancels when it hides the form, and shows it with its values and errors but nothing pending", async () => {
    const { rerender } = render(page("visible"));
    type("name", "a");
    await answer(calls, "Taken");
    expect(shown("name")).toEqual(["a", "Taken", "false"]);
    type("name", "ab");
    type("code", "1");
    expect(shown("name")).toEqual(["ab", "Taken", "true"]);
    expect(shown("code")).toEqual(["1", "", "true"]);
    const [mounted, name] = [form, form.field("name")];

    rerender(page("hidden"));
    expect(abortedValues()).toEqual(["ab"]);
    expect(vi.getTimerCount()).toBe(0);
    await answer(calls, "Old");
    await pass(1000);

    rerender(page("visible"));
    await pass(1000);
    expect(form).toBe(mounted);
    expect(form.field("name")).toBe(name);
    expect(shown("name")).toEqual(["ab", "Taken", "false"]);
    expect(shown("code")).toEqual(["1", "", "false"]);
    // Showing the form restarts nothing by itself.
    expect(asked()).toEqual(["a", "ab"]);
  });

  it("checks edits, delays and submits again once shown, and an old answer can't write", async () => {
    const { rerender } = render(page("visible"));
    type("name", "a");
    type("code", "1");
    rerender(page("hidden"));
    rerender(page("visible"));

    type("name", "ab");
    type("code", "12");
    expect([shown("name"), shown("code")]).toEqual([["ab", "", "true"], ["12", "", "true"]]);
    await answer(calls.slice(0, 1), "Old");
    expect(shown("name")).toEqual(["ab", "", "true"]);
    await pass(299);
    expect(asked()).toEqual(["a", "ab"]);
    await pass(1);
    expect(asked()).toEqual(["a", "ab", "12"]);
    await answer(calls.slice(1), "New");
    expect([shown("name"), shown("code")]).toEqual([["ab", "New", "false"], ["12", "New", "false"]]);

    const submitted = form.submit();
    await answer(calls.slice(3));
    expect(await submitted).toMatchObject({ status: "succeeded" });
    expect(onSubmit.mock.calls.map(([values]) => values)).toEqual([{ name: "ab", code: "12" }]);
  });

  it("remembers which fields had their first check", async () => {
    const { rerender } = render(page("visible", { timing: onBlur }));
    type("name", "a");
    fireEvent.blur(input("name"));
    expect(asked()).toEqual(["a"]);
    rerender(page("hidden", { timing: onBlur }));
    act(() => form.field("code").handleBlur());
    rerender(page("visible", { timing: onBlur }));

    type("name", "ab");
    expect(asked()).toEqual(["a", "ab"]);
    // A blur while hidden only marked the field touched, so it was no first check.
    expect(form.field("code").get().touched).toBe(true);
    type("code", "1");
    await pass(1000);
    expect(asked()).toEqual(["a", "ab"]);
    fireEvent.blur(input("code"));
    expect(asked()).toEqual(["a", "ab", "1"]);
  });
});

describe("a check started by an effect", () => {
  it("has one live run after StrictMode's restart, whose answer counts", async () => {
    render(<Signup auto />);
    expect(asked()).toEqual(["", ""]);
    expect(live()).toEqual([""]);
    expect(shown("name")).toEqual(["", "", "true"]);
    await answer(calls.slice(0, 1), "Old");
    expect(shown("name")).toEqual(["", "", "true"]);
    await answer(calls.slice(1), "New");
    expect(shown("name")).toEqual(["", "Required, New", "false"]);
  });

  it("starts again when an Activity shows the form", async () => {
    const { rerender } = render(page("visible", { auto: true }));
    act(() => form.field("name").setValue("a"));
    rerender(page("hidden", { auto: true }));
    expect(live()).toEqual([]);
    const hidden = calls.length;
    rerender(page("visible", { auto: true }));
    expect(live()).toEqual(["a"]);
    await answer(calls.slice(0, hidden), "Old");
    expect(shown("name")).toEqual(["a", "", "true"]);
    await answer(calls.slice(hidden), "New");
    expect(shown("name")).toEqual(["a", "New", "false"]);
  });
});
