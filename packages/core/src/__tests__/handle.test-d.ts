import { expectTypeOf, it } from "vitest";
import type { Patch, SetValue } from "../handle.js";
import type { DeepReadonly } from "../value.js";

interface Address {
  city: string;
  zip: string;
}

declare const setAge: SetValue<number | null>;
declare const setMixed: SetValue<string | Address>;
declare const setAddresses: SetValue<Address[] | undefined>;
declare const addresses: DeepReadonly<Address[]>;
declare const setAddress: SetValue<Address | undefined>;
declare const setUnknown: SetValue<unknown>;

/** A component generic in its value can write one member of it. */
const setName = <T extends { name: string }>(setValue: SetValue<T["name"]>, name: T["name"]) => {
  setValue(name);
};

it("takes a value or an updater for a leaf", () => {
  expectTypeOf(setAge).returns.toBeVoid();
  setAge(1);
  setAge((previous) => (previous ?? 0) + 1, { edited: false });
  // @ts-expect-error a string isn't a number
  setAge("1");
  // A union that mixes a leaf with an object is written whole, as a leaf.
  setMixed((previous) => previous);
  // @ts-expect-error the zip is missing
  setMixed({ city: "Oslo" });
});

it("takes a whole array, readonly or not, and no updater", () => {
  expectTypeOf(setAddresses).returns.toBeVoid();
  setAddresses(addresses);
  setAddresses(undefined);
  // @ts-expect-error an array has no updater
  setAddresses((previous: Address[]) => previous);
  // @ts-expect-error the zip is missing
  setAddresses([{ city: "Oslo" }]);
});

it("takes a patch for an object, and all of it to replace", () => {
  setAddress({ city: "Oslo" });
  setAddress({ city: "Oslo", zip: "0150" }, { replace: true });
  // @ts-expect-error the zip is missing
  setAddress({ city: "Oslo" }, { replace: true });
  expectTypeOf<Patch<Address>>().toEqualTypeOf<Partial<Address>>();
});

it("takes anything for unknown", () => {
  expectTypeOf(setUnknown).parameter(0).toBeUnknown();
  setUnknown({ city: "Oslo" }, { replace: true });
});

it("can be called for a member of a generic value", () => {
  expectTypeOf(setName<{ name: "a" | "b" }>).parameter(1).toEqualTypeOf<"a" | "b">();
});

it("is invariant in a leaf's value", () => {
  expectTypeOf<SetValue<string>>().not.toExtend<SetValue<string | number>>();
  expectTypeOf<SetValue<string | null>>().not.toExtend<SetValue<string>>();
});
