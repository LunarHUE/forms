import { expectTypeOf, it } from "vitest";
import { define, type FormError, type Readable, Subscribe, type SubmitStatus, useForm, useSelector } from "../index.js";


it("infers the state from the source and the value from the selector", () => {
  const contact = define({ defaultValues: { name: "Ada", age: 36 }, onSubmit: async (values) => values.age });
  const useMounted = (count: Readable<number>) => {
    const form = useForm(contact);
    expectTypeOf(useSelector(form, (state) => state.values.age)).toEqualTypeOf<number>();
    expectTypeOf(useSelector(form.field("name"), (state) => state.errors)).toEqualTypeOf<readonly FormError[]>();
    expectTypeOf(useSelector(form.status, (state) => state)).toEqualTypeOf<SubmitStatus<number>>();
    expectTypeOf(useSelector(count, String, (a, b) => a.length === b.length)).toEqualTypeOf<string>();
    // @ts-expect-error there is no such field
    useSelector(form, (state) => state.values.email);
    // @ts-expect-error it takes a readable
    useSelector({}, () => 1);
    return (
      <>
        <Subscribe source={form} select={(state) => [state.values.age]} equals={(a, b) => a[0] === b[0]}>
          {(value) => { expectTypeOf(value).toEqualTypeOf<number[]>(); return value[0]; }}
        </Subscribe>
        {/* @ts-expect-error a component renders a node */}
        <Subscribe source={form} select={(state) => state.values.age}>{() => () => 1}</Subscribe>
      </>
    );
  };
  expectTypeOf(useMounted).toBeFunction();
});
