import { createForm, createForms, fieldValidators, inputProps, type FieldApi } from "../mini.js";
import { version } from "./solid.js";

/** The markup of the Solid version the tests run on. Hydration keys, and the ids `createUniqueId` gives, differ by version. */
const byVersion = (markup: Record<typeof version, string>): string => markup[version];

/** The id `createUniqueId` gives `MiniApp`'s form. */
export const miniAppId = byVersion({ "2": "0", "1.9": "00", "1.8": "0-0" });

function TextField(props: { field: FieldApi<string>; label: string }) {
  return (
    <label>
      {props.label}
      <input {...inputProps(props.field)} />
    </label>
  );
}

const forms = createForms({ fields: { TextField } });
const Search = forms.define({
  defaultValues: { q: "hats", page: "1" },
  validate: { fields: fieldValidators({ q: (value: string) => (value.trim() ? undefined : { message: "Type something." }) }) },
  onSubmit: (value) => value.q,
});

/** A mini form with a registered component, a field bound inline and the submit status. */
export function MiniApp() {
  const form = createForm(Search);
  return (
    <form.Form>
      {(props) => (
        <form {...props}>
          <form.TextField name="q" label="Query" />
          <form.Field name="page">{(field) => <input aria-label="page" {...inputProps(field)} />}</form.Field>
          <output>{form.state.submission.status}</output>
        </form>
      )}
    </form.Form>
  );
}

// What the server renders for `MiniApp`. The server test checks that
// `renderToString` gives exactly this, and the hydration test hydrates it.

/** The app's markup, as `renderToString` returns it without the hydration script. */
export const miniServerHtml = byVersion({
  "2":
    '<form _hk=1 id="0" novalidate>' +
    '<!--$--><label _hk=2><!--$-->Query<!--/--><input id="0--q" name="q" type="text" value="hats" /></label><!--/-->' +
    '<!--$--><input _hk=4 aria-label="page" id="0--page" name="page" type="text" value="1" /><!--/-->' +
    "<output>idle</output></form>",
  "1.9":
    '<form data-hk="010" id="00" novalidate >' +
    '<!--$--><label data-hk="01100"><!--$-->Query<!--/--><input id="00--q" name="q" type="text" value="hats" /></label><!--/-->' +
    '<!--$--><input data-hk="0120" aria-label="page" id="00--page" name="page" type="text" value="1" /><!--/-->' +
    "<output>idle</output></form>",
  "1.8":
    '<form data-hk="0-1-0" id="0-0" novalidate >' +
    '<!--$--><label data-hk="0-1-1-0-0"><!--$-->Query<!--/--><input id="0-0--q" name="q" type="text" value="hats" /></label><!--/-->' +
    '<!--$--><input data-hk="0-1-2-0" aria-label="page" id="0-0--page" name="page" type="text" value="1" /><!--/-->' +
    "<output>idle</output></form>",
});
