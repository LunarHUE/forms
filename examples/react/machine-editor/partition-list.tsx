import { type FormOf, type Row, useRows } from "@lunarhue/forms-react";
import type { machineEditor } from "./editor.js";
import { RowActions } from "./row-actions.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly disk: Row;
  readonly diskName: string;
}

export function PartitionList({ form, disk, diskName }: Props) {
  // These rows belong to the disk and stay with it when it moves.
  const partitions = form.rows("disks").rows(disk, "partitions");
  const rows = useRows(partitions);
  return (
    <>
      <ol aria-label={`Partitions of ${diskName}`}>
        {rows.map((row, index) => (
          <li key={row.id}>
            <fieldset>
              <legend>Partition {index + 1}</legend>
              <form.TextField field={partitions.field(row, "mount")} label="Mount point" />
              <form.TextField field={partitions.field(row, "size")} label="Size in GB" />
              <RowActions rows={partitions} row={row} index={index} count={rows.length} name={`partition ${index + 1} of ${diskName}`} />
            </fieldset>
          </li>
        ))}
      </ol>
      <button type="button" aria-label={`Add partition to ${diskName}`} onClick={() => partitions.append({ id: crypto.randomUUID() })}>
        Add partition
      </button>
    </>
  );
}
