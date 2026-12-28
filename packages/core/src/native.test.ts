import { expect, expectTypeOf, it, vi } from "vitest";
import { checkbox, handleFormData, integer, multiple, parseForm, text } from "./native.js";

// Node supplies the web APIs at runtime. This project checks types with ES2020 alone.
interface TestData {
  append(key: string, value: string): void;
  get(key: string): string | null;
  getAll(key: string): string[];
  has(key: string): boolean;
}
declare const FormData: new () => TestData;
declare const URLSearchParams: new (init?: string | Record<string, string>) => TestData;

it("reads query parameters and form entries with the same custom reader", () => {
  const parse = parseForm({
    q: text("all"),
    page: integer(1),
    archived: checkbox(),
    tags: multiple(),
    count: (data, key) => data.getAll(key).length,
  });
  for (const data of [new URLSearchParams(), new FormData()]) {
    expect(parse(data)).toEqual({ q: "all", page: 1, archived: false, tags: [], count: 0 });
    data.append("q", "");
    data.append("q", "second");
    data.append("tags", "one");
    data.append("tags", "one");
    data.append("tags", "two");
    data.append("page", "-2");
    data.append("archived", "false");
    data.append("count", "x");
    data.append("ignored", "extra");
    const result = parse(data);
    expectTypeOf(result).toEqualTypeOf<{ q: string; page: number | undefined; archived: boolean; tags: string[]; count: number }>();
    expect(result).toStrictEqual({ q: "", page: -2, archived: true, tags: ["one", "one", "two"], count: 1 });
  }
});

it("keeps invalid numbers distinct from an absent page", () => {
  const parse = parseForm({ page: integer(1) });
  expect(parse(new URLSearchParams("page=")).page).toBe(1);
  expect(parse(new URLSearchParams("page=0")).page).toBe(0);
  for (const page of ["1.5", "1e2", "10px", " ", "9007199254740992"]) {
    expect(parse(new URLSearchParams({ page })).page).toBeUndefined();
  }
});

it("keeps special field names as own properties", () => {
  const parse = parseForm({ ["__proto__"]: text(), constructor: text() });
  expect(parse(new URLSearchParams("__proto__=x&constructor=y"))).toStrictEqual({ ["__proto__"]: "x", constructor: "y" });
});

it("ignores a submit bubbling from another form", () => {
  const save = vi.fn<() => void>();
  const preventDefault = vi.fn<() => void>();
  handleFormData(save)({ target: {}, currentTarget: {}, preventDefault });
  expect(save).not.toHaveBeenCalled();
  expect(preventDefault).not.toHaveBeenCalled();
});
