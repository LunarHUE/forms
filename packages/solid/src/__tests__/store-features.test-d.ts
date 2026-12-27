import { expectTypeOf, it } from "vitest";
import {
  define,
  each,
  field,
  type SolidHeadlessForm,
  type KeyedRows,
  pipe,
  createForm,
  withFields,
  withRows,
  fieldTiming,
  type History,
  type StoreBinding,
  type TimedHandle,
  withFeatures,
  withHistory,
  withStore,
  withTimedValidation,
} from "../index.js";

interface Values {
  title: string;
  lines: { text: string }[];
}
declare const store: StoreBinding<Values>;

it("gives createForm the features next to what the form has", () => {
  const timed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))((_props: { id: string }) => ({
    fields: { title: field(""), lines: each({ text: field("") }) },
    onSubmit: async (values) => values.lines.length,
  }));
  const featured = withFeatures(timed, withStore(store), withHistory());
  const plain = withFeatures(define({ defaultValues: { title: "" }, onSubmit: async () => 1 }), withHistory());
  const mounted = () => {
    const form = createForm(featured, { id: "a" });
    expectTypeOf(form.history).toEqualTypeOf<History>();
    expectTypeOf(form.field("title")).toEqualTypeOf<TimedHandle<string>>();
    expectTypeOf(form.rows("lines")).toEqualTypeOf<KeyedRows<{ text: string }>>();
    expectTypeOf(form.submit).toEqualTypeOf<SolidHeadlessForm<Values, number>["submit"]>();
    expectTypeOf(createForm(plain)).toExtend<SolidHeadlessForm<{ title: string }, number> & { readonly history: History }>();
    // @ts-expect-error the form has no store
    void createForm(plain).bind;
    // @ts-expect-error props are required
    createForm(featured);
    // @ts-expect-error id is a string
    createForm(featured, { id: 1 });
    // @ts-expect-error it takes no props
    createForm(plain, { id: "a" });
  };
  expectTypeOf(mounted).toBeFunction();
});
