import { expect, it } from "vitest";
import { pipe } from "./pipe.js";

it("runs wrappers once in order and lets a prefix be reused", () => {
  const calls: string[] = [];
  const wrap = (name: string) => (define: (value: string) => string) => {
    calls.push(name);
    return (value: string) => define(value) + name;
  };
  const base = (value: string) => value;
  expect(pipe(base)).toBe(base);
  const prefix = pipe(base, wrap("a"), wrap("b"));
  const first = pipe(prefix, wrap("c"));
  const second = pipe(prefix, wrap("d"));
  expect(first("1")).toBe("1abc");
  expect(first("2")).toBe("2abc");
  expect(second("3")).toBe("3abd");
  expect(prefix("4")).toBe("4ab");
  expect(calls).toEqual(["a", "b", "c", "d"]);
});

it("stops at the first unsatisfied requirement", () => {
  const fail = () => { throw new Error("Missing history"); };
  const calls: number[] = [];
  expect(() => pipe(1, fail, () => calls.push(1))).toThrow("Missing history");
  expect(calls).toEqual([]);
});
