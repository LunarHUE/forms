import { describe, expect, it, vi } from "vitest";
import { createRowFinder, findRow } from "./find-row.js";

interface Row { readonly id: string | null }
const row = (id: string | null): Row => ({ id });
const keyOf = ({ id }: Row) => id;
const byId = (item: { id: unknown }) => item.id;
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

/** A `createRowFinder()` after enough lookups that it no longer scans. */
function indexed() {
  const find = createRowFinder();
  for (let at = 0; at < 8; at++) find([a], [b], 0, undefined);
  return find;
}

describe("createRowFinder", () => {
  const none = row(null);
  const nan = { id: Number.NaN };
  it.each([
    ["moves, copies and removals", [a, b, c], [c, { ...a }], byId],
    ["repeats before", [a, { ...a }, b], [b, a], byId],
    ["repeats after", [a, b], [b, a, { ...a }, { ...a }], byId],
    ["the same row at the same index, though its key repeats", [a, { ...a }, b], [a, b, { ...a }], byId],
    ["rows that aren't objects", [a, null, undefined, "x"], [null, undefined, { ...a }, "x"], byId],
    ["null and NaN keys", [none, nan, a], [a, { ...none }, nan], byId],
    ["zeros of either sign", [{ id: 0 }, a], [a, { id: -0 }], byId],
    ["no keyOf", [a, b, c, c], [b, { ...a }, c, a], undefined],
    ["an empty array", [a], [], byId],
  ])("finds what findRow does: %s", (_name, before, after, key) => {
    const find = indexed();
    const scanned = before.map((_, index) => findRow(before, after, index, key));
    expect(before.map((_, index) => find(before, after, index, key))).toEqual(scanned);
    // Again, from the index the first round made.
    expect(before.map((_, index) => find(before, after, index, key))).toEqual(scanned);
  });

  it("keeps two keys of the same array apart", () => {
    const find = indexed();
    const rows = [{ id: "a", name: "b" }, { id: "b", name: "a" }];
    const after = [{ id: "b", name: "b" }, { id: "a", name: "a" }];
    expect(find(rows, after, 0, ({ id }: { id: string }) => id)).toBe(1);
    expect(find(rows, [after[0], null], 0, ({ name }: { name: string }) => name)).toBe(0);
    expect(find(rows, after, 0, ({ name }: { name: string }) => name)).toBe(0);
  });

  it.each([50, 500])("reads keys in proportion to %i rows, and scans for the first eight", (size) => {
    const read = vi.fn<typeof keyOf>(keyOf);
    const before = Array.from({ length: size }, (_, index) => row(String(index)));
    // Every row one further, and the last one first.
    const after = [...before.slice(-1), ...before.slice(0, -1)];
    const find = createRowFinder();
    // A row that stayed uses up none of the eight.
    for (let time = 0; time < 9; time++) expect(find(before, before, 0, read)).toBe(0);
    expect(read).not.toHaveBeenCalled();
    expect(before.map((_, index) => find(before, after, index, read))).toEqual(before.map((_, index) => (index + 1) % size));
    // One read for each lookup, eight scans of both arrays, and an index of either.
    expect(read).toHaveBeenCalledTimes(size + 8 * 2 * size + 2 * size);
  });
});
