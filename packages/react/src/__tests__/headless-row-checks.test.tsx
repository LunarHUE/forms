import { act, render, screen } from "@testing-library/react";
import { Activity, StrictMode, Suspense, use, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  define,
  each,
  field,
  type KeyedRows,
  pipe,
  type Row,
  useFieldState,
  useForm,
  useRows,
  withFeature,
  withFields,
  withRows,
} from "../index.js";
import { settle } from "./helpers.js";

// Asynchronous checks of single rows, a feature an app can write with the
// public steps, stopped and started by React's effects through `onConnect`.
// Testing Library renders everything here under StrictMode.

interface Person {
  readonly id: number;
  readonly email: string;
}

type Outcome = "fulfilled" | "rejected" | "cancelled";

/** Runs at most one check per row. A run ends when its row is removed and when the form disconnects. */
function rowChecks(rows: Pick<KeyedRows<Person>, "get" | "subscribe">, onConnect: (start: () => () => void) => unknown) {
  const pending = new Map<Row, () => void>();
  let connected = false;
  onConnect(() => {
    connected = true;
    const unsubscribe = rows.subscribe(() => {
      const present = new Set(rows.get().rows);
      for (const [row, cancel] of pending) {
        if (present.has(row)) continue;
        cancel();
        onStale(row);
      }
    });
    return () => {
      // Set first, because an abort listener may start other work.
      connected = false;
      unsubscribe();
      for (const cancel of pending.values()) cancel();
    };
  });
  return {
    pending,
    run: (row: Row, start: (signal: AbortSignal) => Promise<string>, apply: (message: string) => void) =>
      new Promise<Outcome>((resolve) => {
        if (!connected) {
          resolve("cancelled");
          return;
        }
        pending.get(row)?.();
        const controller = new AbortController();
        const cancel = () => {
          pending.delete(row);
          resolve("cancelled");
          controller.abort();
        };
        const end = (status: Outcome, message: string) => {
          if (pending.get(row) !== cancel) return;
          pending.delete(row);
          apply(message);
          resolve(status);
        };
        pending.set(row, cancel);
        start(controller.signal).then((message) => end("fulfilled", message), () => end("rejected", "failed"));
      }),
  };
}

const people = pipe(define, withFields, withRows)({
  fields: { members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }) },
  defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
});
const team = withFeature(people, "checks", (owner, onConnect) => rowChecks(owner.rows("members"), onConnect));
const useTeam = () => useForm(team);
type TeamForm = ReturnType<typeof useTeam>;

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

beforeEach(() => {
  calls.length = 0;
  for (const mock of [aborted, applied, settled, onStale]) mock.mockReset();
});

/** Hands what `Team` mounted to the tests. */
function expose(mounted: TeamForm) {
  form = mounted;
}

/** Starts the check of `row`, which puts its message on the row's email, wherever the row is by then. */
function check(to: TeamForm, row: Row, email: string) {
  void to.checks
    .run(
      row,
      (signal) =>
        new Promise<string>((done, fail) => {
          calls.push({ email, done, fail });
          signal.addEventListener("abort", () => aborted(email));
        }),
      (message) => {
        applied(email, message);
        to.rows("members").field(row, "email").setErrors({ message });
      },
    )
    .then((status) => settled(status));
}

interface TeamProps {
  /** Checks each row in an effect, again whenever its email changes. */
  readonly auto?: boolean;
}

function Member({ auto, form: owner, row }: TeamProps & { readonly form: TeamForm; readonly row: Row }) {
  const { value: email } = useFieldState(owner.rows("members").field(row, "email"));
  useEffect(() => {
    if (auto) check(owner, row, email);
  }, [auto, owner, row, email]);
  return <li>{email}</li>;
}

function Team({ auto }: TeamProps) {
  const mounted = useTeam();
  const rows = useRows(mounted.rows("members"));
  useEffect(() => expose(mounted), [mounted]);
  return (
    <ul>
      {rows.map((row) => <Member key={row.id} auto={auto ?? false} form={mounted} row={row} />)}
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
const emailOf = (row: Row) => form.rows("members").field(row, "email");
/** The errors on the emails, each with the index of its row. */
const errors = () => form.rows("members").get().rows.flatMap((row, index) => emailOf(row).get().errors.map(({ message }) => [index, message]));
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
    check(form, first, "a");
    check(form, second, "b");
    // What an abort listener starts is refused too.
    aborted.mockImplementation((email) => { check(form, first, `again ${email}`); });
    unmount();
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(form.checks.pending.size).toBe(0);

    check(form, first, "late");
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
      emailOf(first).setErrors({ message: "kept" });
    });
    check(form, second, "b");
    rerender(page("hidden"));
    expect(abortedEmails()).toEqual(["b"]);
    check(form, second, "hidden");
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

    check(form, second, "b");
    act(() => form.rows("members").move(second, 1));
    calls[1]?.done("taken");
    await act(settle);
    // Each error follows its row, and the answer goes where its row is now.
    expect(errors()).toEqual([[0, "kept"], [1, "taken"]]);
    expect(onStale).not.toHaveBeenCalled();
    expect(abortedEmails()).toEqual(["b"]);
  });

  it("is cancelled with its row, and once only when the form then goes away", async () => {
    const { unmount } = render(<Team />);
    const [first, second] = [rowAt(0), rowAt(1)];
    check(form, first, "a");
    check(form, second, "b");
    onStale.mockImplementation((row) => { expect(form.checks.pending.has(row)).toBe(false); });
    act(() => form.rows("members").remove(first));
    expect(abortedEmails()).toEqual(["a"]);
    expect(onStale.mock.calls).toEqual([[first]]);
    expect(form.checks.pending.has(second)).toBe(true);
    unmount();
    expect(abortedEmails()).toEqual(["a", "b"]);
    expect(onStale).toHaveBeenCalledOnce();
    await finishAll("taken");
    expect(applied).not.toHaveBeenCalled();
  });

  it("is cancelled even when a status listener throws", () => {
    const { unmount } = render(<Team />);
    check(form, rowAt(0), "a");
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
    expect(form.checks.pending.size).toBe(2);
    await finishAll("taken");
    expect(applied.mock.calls).toEqual([["a", "taken"], ["b", "failed"]]);
    expect(errors()).toEqual([[0, "taken"], [1, "failed"]]);
    expect(form.checks.pending.size).toBe(0);
  });

  it("starts again when an Activity shows the form, and the hidden run can't answer for it", async () => {
    const { rerender, unmount } = render(page("visible", true));
    calls.length = 0;
    aborted.mockClear();
    for (let round = 0; round < 2; round++) {
      rerender(page("hidden", true));
      expect(form.checks.pending.size).toBe(0);
      rerender(page("visible", true));
      expect(form.checks.pending.size).toBe(2);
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
    check(form, first, "a");
    await act(async () => {
      root.render(tree(true));
      await settle();
    });
    expect(container.textContent).toContain("loading");
    expect(form.checks.pending.has(first)).toBe(true);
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
