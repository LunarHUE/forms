import { createFieldState, createForm, createTextRef, define, type SolidHeadlessForm } from "../index.js";
import { version } from "./solid.js";

/** Each submission that reached `onSubmit`, settled by hand. */
export const saves: { readonly text: string; readonly signal: { readonly aborted: boolean }; readonly done: (result: string) => void }[] = [];

const Contact = define((props: { readonly id: number; readonly name: string }) => ({
  defaultValues: { name: props.name, email: "" },
  onSubmit: (values, { props: { id }, signal }) =>
    new Promise<string>((done) => {
      saves.push({ text: `${id}: ${values.name}`, signal, done });
    }),
}));

export type ContactForm = SolidHeadlessForm<{ name: string; email: string }, string>;

export function App(props: { readonly onForm?: (form: ContactForm) => void }) {
  const form = createForm(Contact, { id: 1, name: "Ada" });
  props.onForm?.(form);
  const name = form.field("name");
  const state = createFieldState(name);
  const ref = createTextRef(name);
  const result = () => {
    const status = form.status();
    return status.status === "succeeded" ? status.result : status.status;
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <input ref={ref} name="name" value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      <output>{result()}</output>
      <p>{state().dirty ? `edited ${state().value}` : state().value}</p>
    </form>
  );
}

/** What the server renders for `App`. The server test checks it, and the hydration test hydrates it. */
export const appHtml =
  `<form ${{ "2": "_hk=0", "1.9": 'data-hk="00"', "1.8": 'data-hk="0-0"' }[version]}>` +
  '<input name="name" value="Ada"><output>idle</output><p>Ada</p></form>';
