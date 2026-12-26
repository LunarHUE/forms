import { describe, expect, it, vi } from "vitest";
import { findRow } from "./find-row.js";

interface Row { readonly id: string | null }
const row = (id: string | null): Row => ({ id });
const keyOf = ({ id }: Row) => id;
const [a, b, c] = [row("a"), row("b"), row("c")];

describe("findRow", () => {
  it("follows a key to an edited copy, and -1 means the row is gone", () => {
    expect(findRow([a, b, c], [c, { ...a }], 0, keyOf)).toBe(1);
    expect(findRow([a, b, c], [c, { ...a }], 1, keyOf)).toBe(-1);
    expect(findRow([a], [], 0, keyOf)).toBe(-1);
  });

  it("follows only the same object without a key", () => {
    expect(findRow([a, b], [b, a], 0, undefined)).toBe(1);
    expect(findRow([a, b], [b, { ...a }], 0, undefined)).toBe(-1);
  });

  it("is undefined when the key repeats on either side", () => {
    expect(findRow([a, { ...a }], [b, a], 0, keyOf)).toBeUndefined();
    expect(findRow([a, { ...a }], [b], 1, keyOf)).toBeUndefined();
    expect(findRow([a], [b, a, { ...a }], 0, keyOf)).toBeUndefined();
    expect(findRow([a, a], [b, a], 0, undefined)).toBeUndefined();
    expect(findRow([a], [b, a, a], 0, undefined)).toBeUndefined();
  });

  it("keeps the same row at the same index without reading a key", () => {
    const read = vi.fn<typeof keyOf>(keyOf);
    const rows = [a, { ...a }];
    expect(findRow(rows, rows, 1, read)).toBe(1);
    expect(findRow(rows, [a, b, { ...a }], 0, read)).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });

  it("takes null as a unique key, and never calls keyOf for a row that isn't an object", () => {
    const none = row(null);
    expect(findRow([none, a], [a, { ...none }], 0, keyOf)).toBe(1);
    expect(findRow([a, null], [null, undefined, { ...a }], 0, keyOf)).toBe(2);
    expect(findRow([null, a], [a], 0, keyOf)).toBe(-1);
  });
});
