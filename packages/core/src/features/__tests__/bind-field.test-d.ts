import { describe, expectTypeOf, it } from "vitest";
import type { RowFieldHandle } from "../../fields/keyed-rows.js";
import type { StateHandle } from "../../internal/field-handle.js";
import type { TimedHandle } from "../../define/field-timing.js";
import { bindField, type FieldStore } from "../bind-field.js";

interface Address {
  city: string;
  lines: string[];
}

declare const name: StateHandle<string>;
declare const tags: StateHandle<string[]>;
declare const address: StateHandle<Address | undefined>;
declare const plan: TimedHandle<"free" | "pro">;
declare const agree: StateHandle<boolean>;
declare const size: StateHandle<number | null | undefined>;
declare const due: StateHandle<Date>;
declare const bytes: StateHandle<Uint8Array | null>;
declare const cell: RowFieldHandle<string>;
declare function storeOf<T>(): FieldStore<T>;

describe("bindField", () => {
  it("takes each kind of handle with a store of its value", () => {
    expectTypeOf(bindField(name, storeOf<string>())).toEqualTypeOf<() => void>();
    bindField(tags, storeOf<string[]>());
    bindField(address, storeOf<Address | undefined>(), { initial: "form" });
    bindField(plan, storeOf<"free" | "pro">());
    bindField(cell, storeOf<string>());
  });

  it("takes values that are unions, missing or class instances", () => {
    expectTypeOf(bindField(agree, storeOf<boolean>())).toBeFunction();
    bindField(size, storeOf<number | null | undefined>());
    bindField(due, storeOf<Date>());
    bindField(bytes, storeOf<Uint8Array | null>());
    // A setter that returns what it stored, as a Solid signal's does.
    bindField(agree, { ...storeOf<boolean>(), set: (value) => value });
  });

  it("gives `set` the field's own type", () => {
    const { get, subscribe } = storeOf<string[]>();
    bindField(tags, { get, subscribe, set: (value) => { expectTypeOf(value).toEqualTypeOf<string[]>(); } });
  });

  it("refuses a store of another type", () => {
    // @ts-expect-error A number store on a string field.
    expectTypeOf(bindField(name, storeOf<number>())).toBeFunction();
    // @ts-expect-error The store can hold values that the field can't.
    bindField(plan, storeOf<string>());
    // @ts-expect-error The field can be undefined and the store can't.
    bindField(address, storeOf<Address>());
  });
});
