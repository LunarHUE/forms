import type { Row } from "@lunarhue/forms-solid";

interface Props {
  readonly rows: {
    move(this: void, row: Row, to: number): void;
    remove(this: void, row: Row): void;
  };
  readonly row: Row;
  readonly index: number;
  readonly count: number;
  readonly name: string;
}

export function RowActions(props: Props) {
  const move = (by: number) => props.rows.move(props.row, props.index + by);
  return (
    <div>
      <button type="button" aria-label={`Move ${props.name} up`} disabled={props.index === 0} onClick={() => move(-1)}>Up</button>
      <button type="button" aria-label={`Move ${props.name} down`} disabled={props.index === props.count - 1} onClick={() => move(1)}>Down</button>
      <button type="button" aria-label={`Remove ${props.name}`} onClick={() => props.rows.remove(props.row)}>Remove</button>
    </div>
  );
}
