import { expect, it } from "vitest";
import { equalValues, own, sameEntries } from "./equality.js";

class Money {
  constructor(readonly amount: number) {}
}

it.each<[string, unknown, unknown, boolean]>([
  ["NaN with itself", Number.NaN, Number.NaN, true],
  ["0 with -0", 0, -0, false],
  ["null with undefined", null, undefined, false],
  ["null with an object", null, {}, false],
  ["a missing key with undefined", { a: 1 }, { a: 1, b: undefined }, true],
  ["a missing key with null", {}, { a: null }, false],
  ["a missing key with an inherited name", {}, { constructor: Object }, false],
  ["nested objects and arrays", { a: [{ b: 1 }] }, { a: [{ b: 1 }] }, true],
  ["arrays in another order", [1, 2], [2, 1], false],
  ["arrays of another length", [1], [1, undefined], false],
  ["an array with an object of the same keys", [1], { 0: 1 }, false],
  ["dates by timestamp", new Date(5), new Date(5), true],
  ["other dates", new Date(5), new Date(6), false],
  ["invalid dates", new Date(Number.NaN), new Date(Number.NaN), true],
  ["class instances by reference", new Money(1), new Money(1), false],
  ["maps by reference", new Map(), new Map(), false],
])("compares %s", (_, a, b, result) => {
  expect(equalValues(a, b)).toBe(result);
  expect(equalValues(b, a)).toBe(result);
});

it("reads and compares own keys only", () => {
  expect(own({}, "constructor")).toBeUndefined();
  expect(sameEntries({ a: 1 }, { a: 1 })).toBe(true);
  expect(sameEntries({ a: undefined }, { b: undefined })).toBe(false);
  expect(sameEntries({ a: {} }, { a: {} })).toBe(false);
});
