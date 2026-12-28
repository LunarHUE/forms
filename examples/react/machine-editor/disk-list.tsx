import { type FormOf, type Row, useRows } from "@lunarhue/forms-react";
import type { machineEditor } from "./editor.js";
import { PartitionList } from "./partition-list.js";
import { RowActions } from "./row-actions.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
}

function Disk({ form, row, index, count }: Props & { readonly row: Row; readonly index: number; readonly count: number }) {
  const disks = form.rows("disks");
  const name = `disk ${index + 1}`;
  return (
    <fieldset>
      <legend>Disk {index + 1}</legend>
      <form.TextField field={disks.field(row, "label")} label="Label" />
      <PartitionList form={form} disk={row} diskName={name} />
      <RowActions rows={disks} row={row} index={index} count={count} name={name} />
    </fieldset>
  );
}

export function DiskList({ form }: Props) {
  const disks = form.rows("disks");
  const rows = useRows(disks);
  return (
    <section aria-label="Disks">
      <ol>
        {rows.map((row, index) => (
          <li key={row.id}>
            <Disk form={form} row={row} index={index} count={rows.length} />
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => disks.append({ id: crypto.randomUUID() })}>Add disk</button>
    </section>
  );
}
