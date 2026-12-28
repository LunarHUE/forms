import { expectTypeOf, it } from "vitest";
import { createRows, type Row, type RowList, type Rows } from "../rows.js";

const empty: RowList<never> = { items: [], rows: [] };

interface Member {
  readonly id: number;
  readonly name: string;
}

declare const member: Member;
declare const row: Row;
declare const names: RowList<string>;

const members = createRows((item: Member) => item.id);

it("infers the item from the key function", () => {
  expectTypeOf(members).toEqualTypeOf<Rows<Member>>();
  expectTypeOf(members.replace(empty, [member])).toEqualTypeOf<RowList<Member>>();
  expectTypeOf(createRows<string>()).toEqualTypeOf<Rows<string>>();
});

it("takes only its own items and lists", () => {
  const list = members.replace(empty, [member]);
  expectTypeOf(members.set).parameters.toEqualTypeOf<[list: RowList<Member>, row: Row, item: Member]>();
  // @ts-expect-error The name is missing.
  void (() => members.insert(list, 0, { id: 1 }));
  // @ts-expect-error The list holds strings.
  void (() => members.remove(names, row));
  // @ts-expect-error A row is addressed by identity, not by index.
  void (() => members.set(list, 0, member));
});

it("needs a string or number key for every item", () => {
  expectTypeOf(createRows<Member>).parameter(0).toEqualTypeOf<((item: Member) => string | number) | undefined>();
  // @ts-expect-error A key can't be missing.
  createRows((item: { readonly id?: number }) => item.id);
  // @ts-expect-error An object isn't a key.
  createRows((item: Member) => item);
});

it("hands out lists that can't be written to", () => {
  const list = members.replace(empty, [member]);
  expectTypeOf(list.items).toEqualTypeOf<readonly Member[]>();
  // @ts-expect-error The items are readonly.
  void (() => list.items.push(member));
  // @ts-expect-error The rows are readonly.
  void (() => list.rows.push(row));
});
