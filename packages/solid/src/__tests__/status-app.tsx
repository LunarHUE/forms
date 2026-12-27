import { createForm, define } from "../index.js";
import { version } from "./solid.js";

/** Settles the pending submission, by hand. */
export const saves: ((result: string) => void)[] = [];
const note = define({ defaultValues: { title: "" }, onSubmit: () => new Promise<string>((resolve) => { saves.push(resolve); }) });

const createNote = () => createForm(note);
export type NoteForm = ReturnType<typeof createNote>;

export function StatusApp(props: { readonly onForm?: (form: NoteForm) => void }) {
  const form = createNote();
  props.onForm?.(form);
  return <p>{form.status().status}</p>;
}

/** What the server renders for `StatusApp`, whether or not a submission has started. */
export const statusHtml = `<p ${{ "2": "_hk=0", "1.9": 'data-hk="00"', "1.8": 'data-hk="0-0"' }[version]}>idle</p>`;
