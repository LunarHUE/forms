import { rowsScenario as scenario, type StockLine } from "@lunarhue/forms-e2e/contract";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  define,
  each,
  field,
  type KeyedRows,
  type Row,
  withFields,
  withRows,
} from "@lunarhue/forms-solid";
import { For } from "solid-js";
import { SourceProbe } from "../parts.js";

const order = withRows(withFields(define))({
  ...scenario.definition,
  fields: { lines: each({ sku: field(""), name: field("") }, { keyOf: scenario.keyOf }) },
});
const { labels } = scenario;

interface LineProps {
  readonly lines: KeyedRows<StockLine>;
  readonly row: Row;
  readonly index: number;
}

function Line(props: LineProps) {
  // `For` never gives a line another row.
  const { lines, row } = props;
  const name = lines.field(row, "name");
  const state = createFieldState(name);
  const sku = createFieldState(lines.field(row, "sku"));
  const ref = createTextRef(name);
  return (
    <li>
      <label>
        {labels.line(props.index)}
        <input ref={ref} type="text" value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      </label>
      <p data-testid={scenario.shown(sku().value)}>{state().value}</p>
      <button type="button" aria-label={labels.moveUp(props.index)} onClick={() => lines.move(row, props.index - 1)}>
        Up
      </button>
      <button type="button" aria-label={labels.moveDown(props.index)} onClick={() => lines.move(row, props.index + 1)}>
        Down
      </button>
    </li>
  );
}

export function RowsPage() {
  const form = createForm(order);
  const lines = form.rows("lines");
  const rows = createRows(lines);
  return (
    <>
      <form>
        <ol>
          <For each={rows()}>{(row, index) => <Line lines={lines} row={row} index={index()} />}</For>
        </ol>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
