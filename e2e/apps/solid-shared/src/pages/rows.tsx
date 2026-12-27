import { rowsScenario as scenario, type StockTag } from "@lunarhue/forms-e2e/contract";
import {
  createFieldState,
  createForm,
  createRows,
  createTextRef,
  define,
  each,
  type EachRows,
  field,
  type KeyedRows,
  type Row,
  withFields,
  withRows,
} from "@lunarhue/forms-solid";
import { For } from "solid-js";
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

function Tag(props: TagProps) {
  // `For` never gives a tag another row.
  const { rows, row } = props;
  const text = rows.field(row, "text");
  const state = createFieldState(text);
  const id = createFieldState(rows.field(row, "id"));
  const ref = createTextRef(text);
  return (
    <li>
      <label>
        {props.label}
        <input ref={ref} type="text" value={state().value} onInput={(event) => text.setValue(event.currentTarget.value)} />
      </label>
      <p data-testid={scenario.shownTag(props.sku, id().value)}>{state().value}</p>
    </li>
  );
}

interface LineProps {
  readonly rows: EachRows<typeof lines>;
  readonly row: Row;
  readonly index: number;
}

function Line(props: LineProps) {
  // `For` never gives a line another row.
  const { rows, row } = props;
  const name = rows.field(row, "name");
  const state = createFieldState(name);
  const sku = createFieldState(rows.field(row, "sku"));
  const inner = rows.rows(row, "tags");
  const list = createRows(inner);
  const ref = createTextRef(name);
  return (
    <li>
      <label>
        {labels.line(props.index)}
        <input ref={ref} type="text" value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />
      </label>
      <p data-testid={scenario.shown(sku().value)}>{state().value}</p>
      <button type="button" aria-label={labels.moveUp(props.index)} onClick={() => rows.move(row, props.index - 1)}>
        Up
      </button>
      <button type="button" aria-label={labels.moveDown(props.index)} onClick={() => rows.move(row, props.index + 1)}>
        Down
      </button>
      <button type="button" aria-label={labels.remove(props.index)} onClick={() => rows.remove(row)}>
        Remove
      </button>
      <ol>
        <For each={list()}>
          {(tag, tagIndex) => <Tag rows={inner} row={tag} sku={sku().value} label={labels.tag(props.index, tagIndex())} />}
        </For>
      </ol>
    </li>
  );
}

export function RowsPage() {
  const form = createForm(order);
  const rows = form.rows("lines");
  const list = createRows(rows);
  return (
    <>
      <form>
        <ol>
          <For each={list()}>{(row, index) => <Line rows={rows} row={row} index={index()} />}</For>
        </ol>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
