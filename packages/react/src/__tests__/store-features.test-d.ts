import { expectTypeOf, it } from "vitest";
import {
  define,
  each,
  field,
  fieldTiming,
  type HeadlessForm,
  type History,
  type KeyedRows,
  pipe,
  type StoreBinding,
  type TimedHandle,
  useForm,
  withFeatures,
  withFields,
  withHistory,
  withRows,
  withStore,
  withTimedValidation,
} from "../index.js";

interface Values {
  title: string;
  lines: { text: string }[];
}
declare const store: StoreBinding<Values>;

it("gives useForm the features next to what the form has", () => {
  const timed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()))((_props: { id: string }) => ({
    fields: { title: field(""), lines: each({ text: field("") }) },
    onSubmit: async (values) => values.lines.length,
  }));
  const featured = withFeatures(timed, withStore(store), withHistory());
  const plain = withFeatures(define({ defaultValues: { title: "" }, onSubmit: async () => 1 }), withHistory());
  const useMounted = () => {
    const form = useForm(featured, { id: "a" });
    expectTypeOf(form.history).toEqualTypeOf<History>();
    expectTypeOf(form.field("title")).toEqualTypeOf<TimedHandle<string>>();
    expectTypeOf(form.rows("lines")).toEqualTypeOf<KeyedRows<{ text: string }>>();
    expectTypeOf(form.submit).toEqualTypeOf<HeadlessForm<Values, number>["submit"]>();
    expectTypeOf(useForm(plain)).toExtend<HeadlessForm<{ title: string }, number> & { readonly history: History }>();
    // @ts-expect-error the form has no store
    void useForm(plain).bind;
    // @ts-expect-error props are required
    useForm(featured);
    // @ts-expect-error id is a string
    useForm(featured, { id: 1 });
    // @ts-expect-error it takes no props
    useForm(plain, { id: "a" });
  };
  expectTypeOf(useMounted).toBeFunction();
});
