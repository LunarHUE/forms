import { expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { equalValues } from "../equality.js";
import { createFieldHandles } from "../field-handle.js";
import { createFormState } from "../form-state.js";

interface Values {
  name: string;
  age: number | null;
  address: { city: string; zip: string };
  tags: string[];
  note?: string;
}

const initial: Values = { name: "", age: null, address: { city: "", zip: "" }, tags: [] };

it("ties each key to its value type", () => {
  const field = createFieldHandles(createFormState(initial, equalValues));
  expectTypeOf(field("age").get().value).toEqualTypeOf<number | null>();
  expectTypeOf(field("note").get().value).toEqualTypeOf<string | undefined>();
  expectTypeOf(field("name").get().dirty).toEqualTypeOf<boolean>();
  expectTypeOf(field("name").get().errors).toEqualTypeOf<readonly FormError[]>();
  field("age").setValue(3);
  field("age").setValue((previous) => (previous ?? 0) + 1, { edited: false });
  field("tags").setValue(["a"]);
  // @ts-expect-error No such field.
  field("nmae");
  // @ts-expect-error The age isn't a string.
  field("age").setValue("3");
  // @ts-expect-error The updater returns the wrong type.
  field("age").setValue(() => "3");
  // @ts-expect-error The items are strings.
  field("tags").setValue([1]);
});

it("takes a patch for an object, and the whole of it to replace", () => {
  const address = createFieldHandles(createFormState(initial, equalValues))("address");
  expectTypeOf(address.key).toEqualTypeOf<string>();
  address.setValue({ city: "Oslo" });
  address.setValue({ city: "Oslo", zip: "0150" }, { replace: true });
  // @ts-expect-error The zip is missing.
  address.setValue({ city: "Oslo" }, { replace: true });
  // @ts-expect-error No such key.
  address.setValue({ town: "Oslo" });
});

it("makes states readonly at every depth", () => {
  const field = createFieldHandles(createFormState(initial, equalValues));
  expectTypeOf(field("tags").get().value).toEqualTypeOf<readonly string[]>();
  // @ts-expect-error Readonly.
  field("address").get().value.city = "Oslo";
  // @ts-expect-error Readonly.
  field("name").get().touched = true;
  // @ts-expect-error Readonly.
  field("tags").get().value.push("a");
});

it("takes the form's error type, one or a list", () => {
  const field = createFieldHandles(createFormState<Values, string>(initial, equalValues));
  field("name").setErrors("taken");
  field("name").setErrors(["taken"]);
  expectTypeOf(field("name").get().errors).toEqualTypeOf<readonly string[]>();
  // @ts-expect-error Errors are strings here.
  field("name").setErrors({ message: "taken" });
});
