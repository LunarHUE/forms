import { handleSubmit, type UnappliedRowErrors, useForm } from "@lunarhue/forms-react";
import { useState } from "react";
import { createMachineApi } from "./api.js";
import { ConflictList } from "./conflict-list.js";
import { DiskList } from "./disk-list.js";
import { machineEditor } from "./editor.js";
import { SaveButton } from "./save-button.js";
import { useServerChanges } from "./server-changes.js";
import { Toolbar } from "./toolbar.js";

export function Example() {
  const [api] = useState(createMachineApi);
  const [unapplied, reportUnapplied] = useState<readonly UnappliedRowErrors[]>([]);
  const form = useForm(machineEditor, { ...api, reportUnapplied });
  const { loading, message, conflicts, load, settle } = useServerChanges(form, api.refresh);
  return (
    <form onSubmit={handleSubmit(form)} aria-label="Machine">
      <p role="status">{message}</p>
      <ConflictList conflicts={conflicts} onSettle={settle} />
      {/* A save now would overwrite the server's side of a conflict. */}
      <fieldset disabled={conflicts.length > 0}>
        <Toolbar form={form} loading={loading} onLoad={() => void load()} />
        <form.TextField name="name" label="Name" />
        <form.TextField name="region" label="Region" />
        <DiskList form={form} />
        <SaveButton form={form} loading={loading} unapplied={unapplied} />
      </fieldset>
    </form>
  );
}
