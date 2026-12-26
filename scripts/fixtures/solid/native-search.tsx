// A search form whose values stay in the DOM. scripts/size-native.mjs measures it.
import { submitData } from "../native/submit.js";

export function Search(props: { onSearch: (data: FormData) => void }) {
  return (
    <form onSubmit={(event) => submitData(event, props.onSearch)}>
      <input name="q" type="search" aria-label="Search" required />
      <label><input name="in" type="checkbox" value="docs" checked /> Docs</label>
      <label><input name="in" type="checkbox" value="issues" /> Issues</label>
      <button name="action" value="search">Search</button>
    </form>
  );
}
