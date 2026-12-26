import { rowsScenario as scenario, type StockLine } from "@lunarhue/forms-e2e/contract";
import {
  define,
  each,
  field,
  type KeyedRows,
  type Row,
  useFieldState,
  useForm,
  useRows,
  useTextRef,
  withFields,
  withRows,
} from "@lunarhue/forms-react";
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

function Line({ lines, row, index }: LineProps) {
  const name = lines.field(row, "name");
  const { value } = useFieldState(name);
  const { value: sku } = useFieldState(lines.field(row, "sku"));
  return (
    <li>
      <label>
        {labels.line(index)}
        <input ref={useTextRef(name)} type="text" value={value} onChange={(event) => name.setValue(event.target.value)} />
      </label>
      <p data-testid={scenario.shown(sku)}>{value}</p>
      <button type="button" aria-label={labels.moveUp(index)} onClick={() => lines.move(row, index - 1)}>
        Up
      </button>
      <button type="button" aria-label={labels.moveDown(index)} onClick={() => lines.move(row, index + 1)}>
        Down
      </button>
    </li>
  );
}

export function RowsPage() {
  const form = useForm(order);
  const lines = form.rows("lines");
  return (
    <>
      <form>
        <ol>
          {useRows(lines).map((row, index) => (
            <Line key={row.id} lines={lines} row={row} index={index} />
          ))}
        </ol>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
