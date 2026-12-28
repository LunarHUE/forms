import { createForm, handleSubmit, type UnappliedRowErrors } from "@lunarhue/forms-solid";
import { createSignal } from "solid-js";
import { createMachineApi } from "./api.js";
import { ConflictList } from "./conflict-list.js";
import { DiskList } from "./disk-list.js";
import { machineEditor } from "./editor.js";
import { SaveButton } from "./save-button.js";
import { createServerChanges } from "./server-changes.js";
import { Toolbar } from "./toolbar.js";

export function Example() {
  const api = createMachineApi();
  const [unapplied, reportUnapplied] = createSignal<readonly UnappliedRowErrors[]>([]);
  const form = createForm(machineEditor, { ...api, reportUnapplied });
  const { loading, message, conflicts, load, settle } = createServerChanges(form, api.refresh);
  return (
    <form onSubmit={handleSubmit(form)} aria-label="Machine">
      <p role="status">{message()}</p>
      <ConflictList conflicts={conflicts()} onSettle={settle} />
      {/* A save now would overwrite the server's side of a conflict. */}
      <fieldset disabled={conflicts().length > 0}>
        <Toolbar form={form} loading={loading()} onLoad={() => void load()} />
        <form.TextField name="name" label="Name" />
        <form.TextField name="region" label="Region" />
        <DiskList form={form} />
        <SaveButton form={form} loading={loading()} unapplied={unapplied()} />
      </fieldset>
    </form>
  );
}
