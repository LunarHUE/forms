import { expectTypeOf, it } from "vitest";
import type { FormState } from "../../internal/form-state.js";
import type { AsyncChecks } from "../../validation/async.js";
import { createArrayRows, type ArrayKey, type ArrayRows, type ArrayRowsOptions } from "../array-rows.js";
import type { Row, RowList } from "../rows.js";

interface Member {
  readonly id: number;
  readonly name: string;
}

interface Team {
  title: string;
  members: Member[];
  tags: readonly string[];
  pair: [string, number];
  notes?: string[];
  guests: Member[] | null;
}

declare const form: FormState<Team>;
declare const checks: AsyncChecks<Row>;
declare const names: AsyncChecks<string>;
declare const members: ArrayRows<Member>;
declare const member: Member;
declare const row: Row;

it("takes the arrays of any length", () => {
  expectTypeOf<ArrayKey<Team>>().toEqualTypeOf<"members" | "tags">();
  // @ts-expect-error Not an array.
  void (() => createArrayRows(form, "title"));
  // @ts-expect-error A tuple can't grow.
  void (() => createArrayRows(form, "pair"));
  // @ts-expect-error The array may be missing.
  void (() => createArrayRows(form, "notes"));
  // @ts-expect-error The array may be null.
  void (() => createArrayRows(form, "guests"));
  // @ts-expect-error There is no such field.
  void (() => createArrayRows(form, "member"));
});

it("infers the item from the field", () => {
  void (() => {
    expectTypeOf(createArrayRows(form, "members")).toEqualTypeOf<ArrayRows<Member>>();
    expectTypeOf(createArrayRows(form, "tags")).toEqualTypeOf<ArrayRows<string>>();
    createArrayRows(form, "members", {
      keyOf: (item) => {
        expectTypeOf(item).toEqualTypeOf<Member>();
        return item.id;
      },
      onStale: checks.cancel,
    });
  });
});

it("checks the options", () => {
  expectTypeOf<ArrayRowsOptions<Member>>().toHaveProperty("keyOf").toEqualTypeOf<((item: Member) => string | number) | undefined>();
  // @ts-expect-error An object isn't a key.
  void (() => createArrayRows(form, "members", { keyOf: (item) => item }));
  // @ts-expect-error These checks aren't kept by row.
  void (() => createArrayRows(form, "members", { onStale: names.cancel }));
});

it("takes its own items, and rows instead of indexes", () => {
  expectTypeOf(members.get()).toEqualTypeOf<RowList<Member>>();
  void (() => { members.set(row, member); });
  // @ts-expect-error The name is missing.
  void (() => { members.insert(0, { id: 1 }); });
  // @ts-expect-error The items are members.
  void (() => { members.replace(["Ada"]); });
  // @ts-expect-error A row is addressed by identity, not by index.
  void (() => { members.remove(0); });
  // @ts-expect-error The list is readonly.
  void (() => members.get().items.push(member));
});
