import { createRows, type FormOf, type Row } from "@lunarhue/forms-solid";
import { For } from "solid-js";
import type { machineEditor } from "./editor.js";
import { RowActions } from "./row-actions.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly disk: Row;
  readonly diskName: string;
}

export function PartitionList(props: Props) {
  const { form, disk } = props;
  // These rows belong to the disk and stay with it when it moves.
  const partitions = form.rows("disks").rows(disk, "partitions");
  const rows = createRows(partitions);
  return (
    <>
      <ol aria-label={`Partitions of ${props.diskName}`}>
        <For each={rows()}>
          {(row, index) => (
            <li>
              <fieldset>
                <legend>Partition {index() + 1}</legend>
                <form.TextField field={partitions.field(row, "mount")} label="Mount point" />
                <form.TextField field={partitions.field(row, "size")} label="Size in GB" />
                <RowActions rows={partitions} row={row} index={index()} count={rows().length} name={`partition ${index() + 1} of ${props.diskName}`} />
              </fieldset>
            </li>
          )}
        </For>
      </ol>
      <button type="button" aria-label={`Add partition to ${props.diskName}`} onClick={() => partitions.append({ id: crypto.randomUUID() })}>
        Add partition
      </button>
    </>
  );
}
