import { expectTypeOf, it } from "vitest";
import type { FormState } from "../../internal/form-state.js";
import type { ArrayRows } from "../array-rows.js";
import { createBaselineRows, type BaselineRows, type RowSides } from "../baseline-rows.js";
import type { RowList } from "../rows.js";

interface Member {
  readonly id: number;
  readonly name: string;
}

interface Team {
  title: string;
  members: Member[];
  tags: readonly string[];
  notes?: string[];
}

declare const form: FormState<Team>;
declare const members: ArrayRows<Member>;
declare const tags: ArrayRows<string>;
declare const baseline: BaselineRows<Member>;

it("takes an array and its own rows", () => {
  void (() => {
    expectTypeOf(createBaselineRows(form, "members", members)).toEqualTypeOf<BaselineRows<Member>>();
    expectTypeOf(createBaselineRows(form, "tags", tags)).toEqualTypeOf<BaselineRows<string>>();
  });
  // @ts-expect-error These are the rows of another array.
  void (() => createBaselineRows(form, "members", tags));
  // @ts-expect-error Not an array.
  void (() => createBaselineRows(form, "title", tags));
  // @ts-expect-error The array may be missing.
  void (() => createBaselineRows(form, "notes", tags));
});

it("compares the array's own items", () => {
  expectTypeOf(baseline.get()).toEqualTypeOf<RowList<Member>>();
  expectTypeOf(baseline.compare).returns.toEqualTypeOf<RowSides | undefined>();
  // @ts-expect-error The items are members.
  void (() => baseline.compare(["Ada"]));
  // @ts-expect-error The list is readonly.
  void (() => baseline.get().rows.pop());
});
