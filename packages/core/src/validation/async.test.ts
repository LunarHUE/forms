import { describe, expect, it, vi } from "vitest";
import type { FormError } from "../errors.js";
import { equalValues } from "../internal/equality.js";
import { createFormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { PlatformAbortSignal } from "../value.js";
import { createAsyncChecks, type AsyncCheckResult } from "./async.js";

declare function setTimeout(run: () => void, ms: number): unknown;

const cancelled = { status: "cancelled" };
const error = (message: string): FormError => ({ message });
const never = () => new Promise<never>(() => {});
const ignore = () => {};
/** Long enough for every settled promise to reach its handlers. */
const flush = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** A check that keeps its signal and otherwise ignores it. */
function request<T>() {
  const { promise, resolve, reject } = deferred<T>();
  const signals: PlatformAbortSignal[] = [];
  return {
    resolve,
    reject,
    aborted: () => signals.map((signal) => signal.aborted),
    check: (signal: PlatformAbortSignal) => {
      signals.push(signal);
      return promise;
    },
  };
}

/** Never settles, and calls `onAbort` while its run is being cancelled. */
const aborting = (onAbort: () => void) => (signal: PlatformAbortSignal) => {
  // Core compiles without the DOM lib, so the type may lack the method.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  (signal as unknown as { addEventListener(type: "abort", listener: () => void): void }).addEventListener("abort", onAbort);
  return never();
};

describe("results", () => {
  it("applies a result once, in the step that ends the run", async () => {
    const checks = createAsyncChecks<string>();
    const name = request<number>();
    const apply = vi.fn<(result: AsyncCheckResult<number>) => void>(() => {
      expect(checks.pending.has("name")).toBe(false);
    });
    const outcome = checks.run("name", name.check, apply);
    expect(name.aborted()).toEqual([false]);
    expect(checks.pending.has("name")).toBe(true);
    name.resolve(1);
    expect(await outcome).toEqual({ status: "fulfilled", value: 1 });
    expect(apply.mock.calls).toEqual([[{ status: "fulfilled", value: 1 }]]);
    checks.cancel("name");
    expect(name.aborted()).toEqual([false]);
  });

  it("applies rejections and synchronous throws with the untouched cause, even undefined", async () => {
    const checks = createAsyncChecks<string>();
    const cause = new Error("offline");
    const apply = vi.fn<(result: AsyncCheckResult<never>) => void>();
    await checks.run("a", () => Promise.reject(cause), apply);
    await checks.run("b", () => { throw cause; }, apply);
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors
    await checks.run("c", () => Promise.reject(undefined), apply);
    expect(apply.mock.calls).toEqual([cause, cause, undefined].map((reason) => [{ status: "rejected", reason }]));
    expect(apply.mock.calls[0]?.[0]).toHaveProperty("reason", cause);
    expect(checks.pending.size).toBe(0);
  });

  it("never applies before run returns, even for a plain value", async () => {
    const checks = createAsyncChecks<string>();
    const apply = vi.fn<() => void>();
    const outcome = checks.run("name", () => 1, apply);
    expect(apply).not.toHaveBeenCalled();
    await outcome;
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("rejects when apply throws, and the key can run again", async () => {
    const checks = createAsyncChecks<string>();
    const failure = new Error("listener");
    await expect(checks.run("name", () => 1, () => { throw failure; })).rejects.toBe(failure);
    expect(checks.pending.size).toBe(0);
    expect(await checks.run("name", () => 2, ignore)).toEqual({ status: "fulfilled", value: 2 });
  });
});

describe("superseding", () => {
  it("aborts the earlier run, settles it at once and drops its late result", async () => {
    const checks = createAsyncChecks<string>();
    const [old, latest] = [request<string>(), request<string>()];
    const apply = vi.fn<(result: AsyncCheckResult<string>) => void>();
    const first = checks.run("name", old.check, apply);
    const second = checks.run("name", latest.check, apply);
    expect(old.aborted()).toEqual([true]);
    // The old check is still running.
    expect(await first).toEqual(cancelled);
    old.resolve("old");
    await flush();
    expect(apply).not.toHaveBeenCalled();
    expect(checks.pending.has("name")).toBe(true);
    latest.resolve("latest");
    await second;
    expect(apply.mock.calls).toEqual([[{ status: "fulfilled", value: "latest" }]]);
  });

  it("drops a late failure without an unhandled rejection, before and after the latest result", async () => {
    // Vitest fails the run on an unhandled rejection.
    const checks = createAsyncChecks<string>();
    const [first, second] = [request<string>(), request<string>()];
    const apply = vi.fn<(result: AsyncCheckResult<string>) => void>();
    void checks.run("name", first.check, apply);
    void checks.run("name", second.check, apply);
    const latest = checks.run("name", () => "latest", apply);
    first.reject(new Error("aborted"));
    await latest;
    second.reject(new Error("aborted"));
    await flush();
    expect(apply.mock.calls).toEqual([[{ status: "fulfilled", value: "latest" }]]);
  });

  it("drops a result that is superseded after it arrived but before it is applied", async () => {
    const checks = createAsyncChecks<string>();
    const old = request<string>();
    const apply = vi.fn<() => void>();
    const first = checks.run("name", old.check, apply);
    old.resolve("old");
    checks.cancel("name");
    expect(await first).toEqual(cancelled);
    await flush();
    expect(apply).not.toHaveBeenCalled();
  });

  it("leaves other keys and other instances alone", async () => {
    const [checks, other] = [createAsyncChecks<string>(), createAsyncChecks<string>()];
    const [email, same] = [request<number>(), request<number>()];
    const outcomes = [checks.run("email", email.check, ignore), other.run("name", same.check, ignore)];
    void checks.run("name", never, ignore);
    void checks.run("name", never, ignore);
    checks.cancel("name");
    checks.cancel("unknown");
    expect(checks.pending.size).toBe(1);
    checks.dispose();
    expect(email.aborted()).toEqual([true]);
    expect(same.aborted()).toEqual([false]);
    same.resolve(1);
    expect(await Promise.all(outcomes)).toEqual([cancelled, { status: "fulfilled", value: 1 }]);
  });
});

describe("cleanup", () => {
  it("cancels every run and stays usable after cancelAll", async () => {
    const checks = createAsyncChecks<string>();
    const [name, email] = [request<number>(), request<number>()];
    const outcomes = [checks.run("name", name.check, ignore), checks.run("email", email.check, ignore)];
    checks.cancelAll();
    expect([name.aborted(), email.aborted()]).toEqual([[true], [true]]);
    expect(checks.pending.size).toBe(0);
    expect(await Promise.all(outcomes)).toEqual([cancelled, cancelled]);
    expect(await checks.run("name", () => 1, ignore)).toEqual({ status: "fulfilled", value: 1 });
  });

  it("calls no check after dispose", async () => {
    const checks = createAsyncChecks<string>();
    const pending = checks.run("name", never, ignore);
    checks.dispose();
    checks.dispose();
    expect(await pending).toEqual(cancelled);
    const check = vi.fn<() => number>(() => 1);
    expect(await checks.run("name", check, ignore)).toEqual(cancelled);
    expect(check).not.toHaveBeenCalled();
    expect(checks.pending.size).toBe(0);
  });
});

describe("reentrancy", () => {
  it("lets an abort listener supersede the run that aborted it", async () => {
    const checks = createAsyncChecks<string>();
    let inner: Promise<unknown> | undefined;
    void checks.run("name", aborting(() => { inner = checks.run("name", () => "inner", ignore); }), ignore);
    const check = vi.fn<() => string>(() => "outer");
    expect(await checks.run("name", check, ignore)).toEqual(cancelled);
    expect(check).not.toHaveBeenCalled();
    expect(await inner).toEqual({ status: "fulfilled", value: "inner" });
  });

  it("keeps a run that an abort listener starts during cancelAll, and refuses it during dispose", async () => {
    const checks = createAsyncChecks<string>();
    const started: Promise<unknown>[] = [];
    const restart = aborting(() => { started.push(checks.run("email", () => 1, ignore)); });
    void checks.run("name", restart, ignore);
    void checks.run("email", never, ignore);
    checks.cancelAll();
    expect(checks.pending.has("email")).toBe(true);
    void checks.run("name", restart, ignore);
    await started[0];
    checks.dispose();
    expect(await Promise.all(started)).toEqual([{ status: "fulfilled", value: 1 }, cancelled]);
  });

  it("drops the result of a check that cancels or supersedes itself", async () => {
    const checks = createAsyncChecks<string>();
    const apply = vi.fn<(result: AsyncCheckResult<string>) => void>();
    expect(await checks.run("name", () => { checks.cancel("name"); return "old"; }, apply)).toEqual(cancelled);
    let inner: Promise<unknown> | undefined;
    const outer = checks.run("name", () => { inner = checks.run("name", () => "inner", apply); return "outer"; }, apply);
    expect(await outer).toEqual(cancelled);
    await inner;
    expect(apply.mock.calls).toEqual([[{ status: "fulfilled", value: "inner" }]]);
  });

  it("lets apply start the key's next run without cancelling its own", async () => {
    const checks = createAsyncChecks<string>();
    let next: Promise<unknown> | undefined;
    const first = checks.run("name", () => 1, () => { next = checks.run("name", () => 2, ignore); });
    expect(await first).toEqual({ status: "fulfilled", value: 1 });
    expect(await next).toEqual({ status: "fulfilled", value: 2 });
  });
});

describe("with the form state", () => {
  interface Values {
    name: string;
    email: string;
  }
  function make() {
    const form = createFormState<Values>({ name: "", email: "" }, equalValues);
    const checks = createAsyncChecks<keyof Values>();
    const check = (key: keyof Values, run: (signal: PlatformAbortSignal) => Promise<readonly FormError[]>) =>
      checks.run(key, run, (result) => {
        setIssues(form, key, result.status === "fulfilled" ? result.value : [error(String(result.reason))]);
      });
    return { form, checks, check };
  }

  it("replaces the issues and keeps the user errors, those set while pending included", async () => {
    const { form, check } = make();
    form.setErrors("name", [error("before")]);
    const pending = request<readonly FormError[]>();
    const outcome = check("name", pending.check);
    form.setErrors("name", [error("taken")]);
    pending.resolve([error("Too short")]);
    await outcome;
    expect(form.get().errors.name).toEqual([error("Too short"), error("taken")]);
    await check("name", () => Promise.reject(new Error("offline")));
    expect(form.get().errors.name).toEqual([error("Error: offline"), error("taken")]);
    await check("name", async () => []);
    expect(form.get().issues).toEqual({});
    expect(form.get().errors.name).toEqual([error("taken")]);
  });

  it("commits only the latest result of each field, in any order", async () => {
    const { form, check } = make();
    const [old, latest, email] = [request<readonly FormError[]>(), request<readonly FormError[]>(), request<readonly FormError[]>()];
    const listener = vi.fn<() => void>();
    form.subscribe(listener);
    const outcomes = [check("name", old.check), check("email", email.check), check("name", latest.check)];
    latest.resolve([error("latest")]);
    email.resolve([error("email")]);
    old.resolve([error("old")]);
    await Promise.all(outcomes);
    await flush();
    expect(form.get().issues).toEqual({ name: [error("latest")], email: [error("email")] });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("changes nothing after a reset", async () => {
    const { form, checks, check } = make();
    const [late, failing] = [request<readonly FormError[]>(), request<readonly FormError[]>()];
    void check("name", late.check);
    void check("email", failing.check);
    checks.cancelAll();
    form.reset();
    const before = form.get();
    late.resolve([error("late")]);
    failing.reject(new Error("late"));
    await flush();
    expect(form.get()).toBe(before);
  });

  it("keeps the issues when a listener throws, and rejects with its error", async () => {
    const { form, check } = make();
    const failure = new Error("listener");
    form.subscribe(() => { throw failure; });
    await expect(check("name", async () => [error("Required")])).rejects.toBe(failure);
    expect(form.get().issues.name).toEqual([error("Required")]);
  });
});

it("follows a row by identity when it moves, and drops the check of a removed one", async () => {
  const [a, b] = [{ id: "a" }, { id: "b" }];
  let rows = [a, b];
  const checks = createAsyncChecks<object>();
  const [first, second] = [request<string>(), request<string>()];
  const placed: [number, unknown][] = [];
  const start = (row: object, check: typeof first.check) =>
    checks.run(row, check, (result) => {
      placed.push([rows.findIndex((other) => other === row), result]);
    });
  const outcomes = [start(a, first.check), start(b, second.check)];
  rows = [b];
  checks.cancel(a);
  first.resolve("a");
  second.resolve("b");
  expect(await Promise.all(outcomes)).toEqual([cancelled, { status: "fulfilled", value: "b" }]);
  expect(placed).toEqual([[0, { status: "fulfilled", value: "b" }]]);
});
