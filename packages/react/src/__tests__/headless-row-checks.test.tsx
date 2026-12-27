import { act, render, screen } from "@testing-library/react";
import { Activity, StrictMode, Suspense, use, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import type { RowsForm } from "../../../core/src/define/field-rows.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { each } from "../../../core/src/fields/each.js";
import { field } from "../../../core/src/fields/field.js";
import type { Row } from "../../../core/src/fields/rows.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import type { AsyncChecks } from "../../../core/src/validation/async.js";
import { useCheckedRows, useRows } from "./headless.js";
import { settle } from "./helpers.js";

// Asynchronous checks of single rows, stopped and started by React's effects.
// Testing Library renders everything here under StrictMode.

const fields = { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) };
const team = pipe(
  defineForm,
  withFields,
  withOutput,
)({ fields, defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] } });
type TeamForm = RowsForm<typeof fields, undefined>["form"];

/** One call of the check. It ignores its signal and settles by hand, like a request that can't be stopped. */
interface Call {
  readonly email: string;
  readonly done: (message: string) => void;
  readonly fail: (error: unknown) => void;
}

const calls: Call[] = [];
const aborted = vi.fn<(email: string) => void>();
const applied = vi.fn<(email: string, message: string) => void>();
const settled = vi.fn<(status: string) => void>();
const onStale = vi.fn<(row: Row) => void>();
let form: TeamForm;
let checks: AsyncChecks<Row>;

beforeEach(() => {
  calls.length = 0;
  for (const mock of [aborted, applied, settled, onStale]) mock.mockReset();
});

/** Hands what `Team` mounted to the tests. */
function expose(mounted: { readonly form: TeamForm; readonly checks: AsyncChecks<Row> }) {
  ({ form, checks } = mounted);
}

/** Starts the check of `row`, which puts its message on wherever the row is by then. */
function check(on: AsyncChecks<Row>, to: TeamForm, row: Row, email: string) {
  void on
    .run(
      row,
      (signal) =>
        new Promise<string>((done, fail) => {
          calls.push({ email, done, fail });
          signal.addEventListener("abort", () => aborted(email));
        }),
      (result) => {
        const message = result.status === "fulfilled" ? result.value : "failed";
        applied(email, message);
        const index = to.rows("members").get().rows.indexOf(row);
        const { errors } = to.field("members").get();
        to.field("members").setErrors([...errors.filter(({ path }) => path?.[1] !== index), { message, path: ["members", index, "email"] }]);
      },
    )
    .then(({ status }) => settled(status));
}

interface TeamProps {
  /** Checks each row in an effect, again whenever its email changes. */
  readonly auto?: boolean;
}

function Member(props: TeamProps & { readonly form: TeamForm; readonly checks: AsyncChecks<Row>; readonly row: Row; readonly email: string }) {
  const { auto, form: owner, checks: own, row, email } = props;
  useEffect(() => {
    if (auto) check(own, owner, row, email);
  }, [auto, own, owner, row, email]);
  return <li>{email}</li>;
}

function Team({ auto }: TeamProps) {
  const mounted = useCheckedRows({ definition: team, engine: createSubmissionEngine, onStale });
  const { items, rows } = useRows(mounted.form.field("members"), mounted.form.rows("members"));
  useEffect(() => expose(mounted), [mounted]);
  return (
    <ul>
      {rows.map((row, index) => (
        <Member key={row.id} auto={auto ?? false} form={mounted.form} checks={mounted.checks} row={row} email={items[index]?.email ?? ""} />
      ))}
    </ul>
  );
}

function Text({ text }: { readonly text: Promise<string> }) {
  return <p>{use(text)}</p>;
}

const page = (mode: "visible" | "hidden", auto?: boolean) => <Activity mode={mode}><Team auto={auto ?? false} /></Activity>;

function rowAt(index: number): Row {
  const row = form.rows("members").get().rows[index];
  if (!row) throw new Error(`There is no row ${index}.`);
  return row;
}

const shown = () => screen.getAllByRole("listitem").map(({ textContent }) => textContent);
const errors = () => form.field("members").get().errors.map(({ message, path }) => [path?.[1], message]);
const emails = () => calls.map(({ email }) => email);
const abortedEmails = () => aborted.mock.calls.map(([email]) => email);
const statuses = () => settled.mock.calls.map(([status]) => status);

/** Settles every call so far, the even ones with a message and the odd ones by failing. */
async function finishAll(message: string) {
  await act(async () => {
    for (const [index, { done, fail }] of calls.entries()) {
      if (index % 2) fail(new Error(message));
      else done(message);
    }
    await settle();
  });
}

describe("a pending row check", () => {
  it("is cancelled once on unmount, and nothing can start another", async () => {
    const { unmount } = render(<Team />);
    const [first, second] = [rowAt(0), rowAt(1)];
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    check(checks, form, first, "a");
    check(checks, form, second, "b");
    // What an abort listener starts is refused too.
    aborted.mockImplementation((email) => { check(checks, form, first, `again ${email}`); });
    unmount();
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(checks.pending.size).toBe(0);

    check(checks, form, first, "late");
    await finishAll("taken");
    expect(emails()).toEqual(["a", "b"]);
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(statuses()).toEqual(Array.from({ length: 5 }, () => "cancelled"));
    expect(applied).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(onStale).not.toHaveBeenCalled();
  });

  it("is cancelled when an Activity hides the form, which keeps its rows and takes checks again when shown", async () => {
    const { rerender } = render(page("visible"));
    const [mounted, first, second] = [form, rowAt(0), rowAt(1)];
    act(() => {
      form.rows("members").move(second, 0);
      form.field("members").setErrors([{ message: "kept", path: ["members", 1, "email"] }]);
    });
    check(checks, form, second, "b");
    rerender(page("hidden"));
    expect(abortedEmails()).toEqual(["b"]);
    check(checks, form, second, "hidden");
    await finishAll("taken");
    expect(emails()).toEqual(["b"]);
    expect(statuses()).toEqual(["cancelled", "cancelled"]);

    rerender(page("visible"));
    expect(form).toBe(mounted);
    expect([rowAt(0), rowAt(1)]).toEqual([second, first]);
    expect(rowAt(0)).toBe(second);
    expect(shown()).toEqual(["b", "a"]);
    expect(errors()).toEqual([[1, "kept"]]);
    expect(applied).not.toHaveBeenCalled();
    // Showing the form restarts nothing by itself.
    expect(emails()).toEqual(["b"]);

    check(checks, form, second, "b");
    act(() => form.rows("members").move(second, 1));
    calls[1]?.done("taken");
    await act(settle);
    // The move is an edit, which clears the errors set by hand. The answer goes where the row is now.
    expect(errors()).toEqual([[1, "taken"]]);
    expect(onStale).not.toHaveBeenCalled();
    expect(abortedEmails()).toEqual(["b"]);
  });

  it("is cancelled with its row, and once only when the form then goes away", async () => {
    const { unmount } = render(<Team />);
    const [first, second] = [rowAt(0), rowAt(1)];
    check(checks, form, first, "a");
    check(checks, form, second, "b");
    onStale.mockImplementation((row) => { expect(checks.pending.has(row)).toBe(false); });
    act(() => form.rows("members").remove(first));
    expect(abortedEmails()).toEqual(["a"]);
    expect(onStale.mock.calls).toEqual([[first]]);
    expect(checks.pending.has(second)).toBe(true);
    unmount();
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(onStale).toHaveBeenCalledOnce();
    await finishAll("taken");
    expect(applied).not.toHaveBeenCalled();
  });

  it("is cancelled even when a status listener throws", () => {
    const { unmount } = render(<Team />);
    check(checks, form, rowAt(0), "a");
    void form.submit();
    form.status.subscribe(() => { throw new Error("stop"); });
    expect(unmount).toThrow("stop");
    expect(abortedEmails()).toEqual(["a"]);
  });
});

describe("a check started by an effect", () => {
  it("has one live run per row under StrictMode, and applies each result once", async () => {
    render(<Team auto />);
    // The extra unmount cancelled the first run of each row.
    expect(emails()).toEqual(["a", "b", "a", "b"]);
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(checks.pending.size).toBe(2);
    await finishAll("taken");
    expect(applied.mock.calls).toEqual([["a", "taken"], ["b", "failed"]]);
    expect(errors()).toEqual([[0, "taken"], [1, "failed"]]);
    expect(checks.pending.size).toBe(0);
  });

  it("starts again when an Activity shows the form, and the hidden run can't answer for it", async () => {
    const { rerender, unmount } = render(page("visible", true));
    calls.length = 0;
    aborted.mockClear();
    for (let round = 0; round < 2; round++) {
      rerender(page("hidden", true));
      expect(checks.pending.size).toBe(0);
      rerender(page("visible", true));
      expect(checks.pending.size).toBe(2);
    }
    // StrictMode may start and cancel extra runs, so only the last of each row is live.
    const last = calls.slice(-2);
    for (const { done } of calls.slice(0, -2)) done("old");
    await act(settle);
    expect(applied).not.toHaveBeenCalled();
    for (const { done } of last) done("new");
    await act(settle);
    expect(applied.mock.calls).toEqual([["a", "new"], ["b", "new"]]);

    aborted.mockClear();
    unmount();
    expect(aborted).not.toHaveBeenCalled();
  });
});

describe("Suspense", () => {
  it.each([
    { strict: false, name: "keeps a check running while the fallback is shown", aborts: [], results: [["a", "taken"]] },
    { strict: true, name: "cancels it on reveal only in StrictMode, which runs the effects twice", aborts: ["a"], results: [] },
  ])("$name", async ({ strict, aborts, results }) => {
    let load!: (text: string) => void;
    const text = new Promise<string>((done) => { load = done; });
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);
    const tree = (loading: boolean) => {
      const content = <Suspense fallback={<p>loading</p>}><Team />{loading && <Text text={text} />}</Suspense>;
      return strict ? <StrictMode>{content}</StrictMode> : content;
    };
    act(() => root.render(tree(false)));
    const [mounted, first] = [form, rowAt(0)];
    check(checks, form, first, "a");
    await act(async () => {
      root.render(tree(true));
      await settle();
    });
    expect(container.textContent).toContain("loading");
    expect(checks.pending.has(first)).toBe(true);
    expect(aborted).not.toHaveBeenCalled();
    await act(async () => {
      load("loaded");
      await settle();
    });
    expect(container.textContent).toContain("loaded");
    expect(abortedEmails()).toEqual(aborts);
    await finishAll("taken");
    expect(applied.mock.calls).toEqual(results);
    expect(form).toBe(mounted);
    expect(rowAt(0)).toBe(first);
    act(() => root.unmount());
    container.remove();
  });
});
