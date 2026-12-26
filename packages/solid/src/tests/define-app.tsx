import { createSignal, onCleanup } from "solid-js";
import { createForm, define, type SolidHeadlessForm, type StateHandle } from "../index.js";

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

/** A field's state as an accessor. */
export function createState(handle: StateHandle<string>) {
  const [state, setState] = createSignal(handle.get());
  onCleanup(handle.subscribe(() => setState(handle.get())));
  return state;
}

export function App(props: { readonly onForm?: (form: ContactForm) => void }) {
  const form = createForm(Contact, { id: 1, name: "Ada" });
  props.onForm?.(form);
  const name = form.field("name");
  const state = createState(name);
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
      <input name="name" value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      <output>{result()}</output>
    </form>
  );
}
