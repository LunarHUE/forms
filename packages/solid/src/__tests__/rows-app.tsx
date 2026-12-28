import { For } from "solid-js";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  define,
  each,
  field,
  type FormRows,
  type KeyedRows,
  type Row,
  type SolidHeadlessForm,
  withFields,
  withRows,
} from "../index.js";
import { version } from "./solid.js";

// Keyed rows of a form, all through the package's entry.

const lines = each({ sku: field(""), name: field("") }, { keyOf: ({ sku }) => sku });
export interface Line {
  sku: string;
  name: string;
}
const start: Line[] = [
  { sku: "pen", name: "Pens" },
  { sku: "ink", name: "Ink" },
  { sku: "pad", name: "Pads" },
];
const Order = withRows(withFields(define))({
  fields: { lines },
  defaultValues: { lines: start },
  onSubmit: (values) => values.lines.map(({ name }) => name).join(),
});
export type OrderForm = SolidHeadlessForm<{ lines: Line[] }, string> & { readonly rows: FormRows<{ lines: typeof lines }> };

interface RowsAppProps {
  readonly onForm?: (form: OrderForm) => void;
  /** Gets the row's id each time its value is rendered. */
  readonly onValue?: (id: string) => void;
}

function LineRow(props: { readonly rows: KeyedRows<Line>; readonly row: Row; readonly onValue: RowsAppProps["onValue"] }) {
  const { rows, row, onValue } = props;
  const name = rows.field(row, "name");
  const state = createFieldState(name);
  const ref = createTextRef(name);
  const value = () => {
    onValue?.(row.id);
    return state().value;
  };
  return (
    <li>
      <input ref={ref} name={rows.field(row, "sku").get().value} value={value()} onInput={(event) => name.setValue(event.currentTarget.value)} />
    </li>
  );
}

export function RowsApp(props: RowsAppProps) {
  const { onForm, onValue } = props;
  const form = createForm(Order);
  onForm?.(form);
  const members = form.rows("lines");
  const rows = createRows(members);
  return (
    <ul>
      <For each={rows()}>{(row) => <LineRow rows={members} row={row} onValue={onValue} />}</For>
    </ul>
  );
}

/** The hydration keys of the list and of each row, by Solid version. */
const keys = {
  // `createRows` takes the first two.
  "2": { list: "_hk=2", row: (index: number) => `_hk=3${index}0` },
  "1.9": { list: 'data-hk="00"', row: (index: number) => `data-hk="01${index}0"` },
  "1.8": { list: 'data-hk="0-0"', row: (index: number) => `data-hk="0-1-${index}-0"` },
}[version];

/** What the server renders for `RowsApp`. The server test checks it, and the hydration test hydrates it. */
export const rowsHtml = `<ul ${keys.list}>${start
  .map(({ sku, name }, index) => `<li ${keys.row(index)}><input name="${sku}" value="${name}"></li>`)
  .join("")}</ul>`;
