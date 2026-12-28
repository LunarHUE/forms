import { expectTypeOf, it } from "vitest";
import { createForm, createSelection, define, type FormError, Subscribe, type SubmitStatus } from "../index.js";


it("infers the state from a readable or an accessor, and the value from the selector", () => {
  const contact = define({ defaultValues: { name: "Ada", age: 36 }, onSubmit: async (values) => values.age });
  const mounted = () => {
    const form = createForm(contact);
    expectTypeOf(createSelection(form, (state) => state.values.age)).toEqualTypeOf<() => number>();
    expectTypeOf(createSelection(form.field("name"), (state) => state.errors)).toEqualTypeOf<() => readonly FormError[]>();
    expectTypeOf(createSelection(form.status, (state) => state)).toEqualTypeOf<() => SubmitStatus<number>>();
    // @ts-expect-error there is no such field
    createSelection(form, (state) => state.values.email);
    // @ts-expect-error it takes a readable or an accessor
    createSelection({}, () => 1);
    return (
      <Subscribe source={form} select={(state) => [state.values.age]} equals={(a, b) => a[0] === b[0]}>
        {(value) => { expectTypeOf(value).toEqualTypeOf<() => number[]>(); return <p>{value()[0]}</p>; }}
      </Subscribe>
    );
  };
  expectTypeOf(mounted).toBeFunction();
});
