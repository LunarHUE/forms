import { rowsScenario as scenario, type StockTag } from "@lunarhue/forms-e2e/contract";
import {
  define,
  each,
  type EachRows,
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
import { SourceProbe } from "../source-probe.js";

const tags = each({ id: field(""), text: field("") }, { keyOf: scenario.tagKeyOf });
const lines = each({ sku: field(""), name: field(""), tags }, { keyOf: scenario.keyOf });
const order = withRows(withFields(define))({ ...scenario.definition, fields: { lines } });
const { labels } = scenario;

interface TagProps {
  readonly rows: KeyedRows<StockTag>;
  readonly row: Row;
  readonly sku: string;
  readonly label: string;
}

function Tag({ rows, row, sku, label }: TagProps) {
  const text = rows.field(row, "text");
  const { value } = useFieldState(text);
  const { value: id } = useFieldState(rows.field(row, "id"));
  return (
    <li>
      <label>
        {label}
        <input ref={useTextRef(text)} type="text" value={value} onChange={(event) => text.setValue(event.target.value)} />
      </label>
      <p data-testid={scenario.shownTag(sku, id)}>{value}</p>
    </li>
  );
}

interface LineProps {
  readonly rows: EachRows<typeof lines>;
  readonly row: Row;
  readonly index: number;
}

function Line({ rows, row, index }: LineProps) {
  const name = rows.field(row, "name");
  const { value } = useFieldState(name);
  const { value: sku } = useFieldState(rows.field(row, "sku"));
  const inner = rows.rows(row, "tags");
  return (
    <li>
      <label>
        {labels.line(index)}
        <input ref={useTextRef(name)} type="text" value={value} onChange={(event) => name.setValue(event.target.value)} />
      </label>
      <p data-testid={scenario.shown(sku)}>{value}</p>
      <button type="button" aria-label={labels.moveUp(index)} onClick={() => rows.move(row, index - 1)}>
        Up
      </button>
      <button type="button" aria-label={labels.moveDown(index)} onClick={() => rows.move(row, index + 1)}>
        Down
      </button>
      <button type="button" aria-label={labels.remove(index)} onClick={() => rows.remove(row)}>
        Remove
      </button>
      <ol>
        {useRows(inner).map((tag, tagIndex) => (
          <Tag key={tag.id} rows={inner} row={tag} sku={sku} label={labels.tag(index, tagIndex)} />
        ))}
      </ol>
    </li>
  );
}

export function RowsPage() {
  const form = useForm(order);
  const rows = form.rows("lines");
  return (
    <>
      <form>
        <ol>
          {useRows(rows).map((row, index) => (
            <Line key={row.id} rows={rows} row={row} index={index} />
          ))}
        </ol>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
