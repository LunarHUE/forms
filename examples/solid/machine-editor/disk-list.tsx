import { createRows, type FormOf, type Row } from "@lunarhue/forms-solid";
import { For } from "solid-js";
import type { machineEditor } from "./editor.js";
import { PartitionList } from "./partition-list.js";
import { RowActions } from "./row-actions.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
}

function Disk(props: Props & { readonly row: Row; readonly index: number; readonly count: number }) {
  // `For` never gives a disk another row.
  const { form, row } = props;
  const disks = form.rows("disks");
  const name = () => `disk ${props.index + 1}`;
  return (
    <fieldset>
      <legend>Disk {props.index + 1}</legend>
      <form.TextField field={disks.field(row, "label")} label="Label" />
      <PartitionList form={form} disk={row} diskName={name()} />
      <RowActions rows={disks} row={row} index={props.index} count={props.count} name={name()} />
    </fieldset>
  );
}

export function DiskList(props: Props) {
  const { form } = props;
  const disks = form.rows("disks");
  const rows = createRows(disks);
  return (
    <section aria-label="Disks">
      <ol>
        <For each={rows()}>
          {(row, index) => <li><Disk form={form} row={row} index={index()} count={rows().length} /></li>}
        </For>
      </ol>
      <button type="button" onClick={() => disks.append({ id: crypto.randomUUID() })}>Add disk</button>
    </section>
  );
}
