import { createFieldState, createForm, createTextRef, define, type SolidHeadlessForm } from "../index.js";
import { version } from "./solid.js";

// A form with a textarea, for the server rendering and hydration tests.

const Post = define({ defaultValues: { body: "Dear Ada" } });
export type PostForm = SolidHeadlessForm<{ body: string }, void>;

export function PostApp(props: { readonly onForm?: (form: PostForm) => void }) {
  const { onForm } = props;
  const form = createForm(Post);
  onForm?.(form);
  const body = form.field("body");
  const state = createFieldState(body);
  const ref = createTextRef(body);
  return <textarea ref={ref} name="body" value={state().value} onInput={(event) => body.setValue(event.currentTarget.value)} />;
}

/** Solid 1 writes the text to an attribute that no browser shows. */
const served = {
  "2": '<textarea _hk=0 name="body">Dear Ada</textarea>',
  "1.9": '<textarea data-hk="00" name="body" value="Dear Ada"></textarea>',
  "1.8": '<textarea data-hk="0-0" name="body" value="Dear Ada"></textarea>',
};

/** What the server renders for `PostApp`. The server test checks it, and the hydration test hydrates it. */
export const postHtml = served[version];
