import { createForm, createSelection, define, Subscribe } from "../index.js";

const createContact = (pending?: Promise<void>) => createForm(define({ defaultValues: { name: "Ada", age: 36 }, onSubmit: async (values) => { await pending; return values.name; } }));
export type ContactForm = ReturnType<typeof createContact>;

export function SelectionApp(props: { readonly pending?: Promise<void>; readonly onForm?: (form: ContactForm) => void }) {
  const form = createContact(props.pending);
  props.onForm?.(form);
  const age = createSelection(form, ({ values }) => values.age);
  return (
    <main>
      <p>{age()}</p>
      <Subscribe source={form.field("name")} select={({ value }) => ({ value })}>{(name) => <b>{name().value}</b>}</Subscribe>
      <Subscribe source={form.status} select={({ status }) => status}>{(status) => <i>{status()}</i>}</Subscribe>
    </main>
  );
}

/** What Solid 2's server renders for `SelectionApp`. The server test checks it, and the hydration test hydrates it. */
export const selectionHtml =
  "<main _hk=1><p>36</p><!--$--><b _hk=4>Ada</b><!--/--><!--$--><i _hk=7>idle</i><!--/--></main>";
