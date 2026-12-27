import { expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import { equalValues } from "../equality.js";
import { createFormState } from "../form-state.js";
import { setIssues } from "../issues.js";

interface Values {
  name: string;
  age: number | null;
  address: { city: string };
  note?: string;
}

const initial: Values = { name: "", age: null, address: { city: "" } };

it("infers the values and ties each key to its type", () => {
  const form = createFormState(initial, equalValues);
  form.setValue("age", 3);
  form.setValue("address", { city: "Oslo" }, { edited: false });
  form.setErrors("name", [{ message: "taken" }]);
  // @ts-expect-error The age isn't a string.
  form.setValue("age", "3");
  // @ts-expect-error No such field.
  form.setValue("nmae", "");
  // @ts-expect-error No such field.
  form.setTouched("nmae");
  // @ts-expect-error Errors are `FormError`s unless the form says otherwise.
  form.setErrors("name", ["taken"]);
  setIssues(form, "name", [{ message: "short" }]);
  // @ts-expect-error No such field.
  setIssues(form, "nmae", []);
  // @ts-expect-error Issues have the form's error type.
  setIssues(form, "name", ["short"]);
  expectTypeOf(form.get().errors.name).toEqualTypeOf<readonly FormError[] | undefined>();
  expectTypeOf(form.get().issues).toEqualTypeOf(form.get().errors);
  expectTypeOf(form.get().dirty.address).toEqualTypeOf<true | undefined>();
  expectTypeOf(form.run(() => 1)).toEqualTypeOf<number>();
});

it("makes snapshots readonly at every depth", () => {
  const { values, baseline, touched } = createFormState(initial, equalValues).get();
  expectTypeOf(values.age).toEqualTypeOf<number | null>();
  // @ts-expect-error Readonly.
  values.address.city = "Oslo";
  // @ts-expect-error Readonly.
  baseline.name = "";
  // @ts-expect-error Readonly.
  touched.name = true;
});

it("takes an error type, and one reset target at a time", () => {
  const form = createFormState<Values, string>(initial, equalValues);
  form.setErrors("name", ["taken"]);
  form.subscribe((snapshot, previous) => {
    expectTypeOf(snapshot).toEqualTypeOf(previous);
    expectTypeOf(snapshot.errors.name).toEqualTypeOf<readonly string[] | undefined>();
  });
  form.reset({ values: initial });
  form.reset({ to: "initial" });
  // @ts-expect-error Pass `to` or `values`, not both.
  form.reset({ to: "initial", values: initial });
  // @ts-expect-error The values must be whole.
  form.reset({ values: { name: "" } });
});
