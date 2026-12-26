import { describe, expect, it } from "vitest";
import { written } from "./write.js";

describe("written", () => {
  it("writes the patch over a copy one level deep and shares untouched keys", () => {
    const initial = { a: 1, b: { x: 1 } };
    const next = written(initial, { a: 2 });
    expect(next).toEqual({ a: 2, b: { x: 1 } });
    expect(next).toHaveProperty("b", initial.b);
    expect(initial.a).toBe(1);
  });

  it("returns the target when nothing differs", () => {
    const initial = { a: 1, b: undefined };
    expect(written(initial, { a: 1, b: undefined })).toBe(initial);
    expect(written(initial, { c: undefined })).toEqual({ a: 1, b: undefined, c: undefined });
  });

  it("starts from an empty object when the target is not a plain object", () => {
    expect(written(undefined, { a: 1 })).toEqual({ a: 1 });
    expect(written(undefined, {})).toEqual({});
    expect(written([1], { a: 1 })).toEqual({ a: 1 });
  });

  it("calls an updater, and replaces when asked or when the value is no plain object", () => {
    const initial = { a: 1, b: 2 };
    expect(written(initial, (previous: unknown) => ({ a: previous === initial }))).toEqual({ a: true, b: 2 });
    const next = { a: 1 };
    expect(written(initial, next, { replace: true })).toBe(next);
    const list = [1];
    expect(written(initial, list)).toBe(list);
  });

  it("keeps a null prototype and writes `__proto__` as a key", () => {
    const bare: object = Object.create(null);
    expect(Object.getPrototypeOf(written(bare, { a: 1 }))).toBeNull();
    const patch: Record<string, unknown> = JSON.parse('{"__proto__":{"polluted":true}}');
    const plain = written({}, patch);
    expect(Object.getPrototypeOf(plain)).toBe(Object.prototype);
    expect(Object.getOwnPropertyNames(plain)).toEqual(["__proto__"]);
  });
});
