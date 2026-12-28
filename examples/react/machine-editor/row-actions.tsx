import type { Row } from "@lunarhue/forms-react";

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

export function RowActions({ rows, row, index, count, name }: Props) {
  return (
    <div>
      <button type="button" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => rows.move(row, index - 1)}>Up</button>
      <button type="button" aria-label={`Move ${name} down`} disabled={index === count - 1} onClick={() => rows.move(row, index + 1)}>Down</button>
      <button type="button" aria-label={`Remove ${name}`} onClick={() => rows.remove(row)}>Remove</button>
    </div>
  );
}
