import { handleSubmit, useForm } from "@lunarhue/forms-react";
import { useState } from "react";
import { createMachineApi } from "./api.js";
import { DiskList } from "./disk-list.js";
import { machineEditor } from "./editor.js";
import { SaveButton } from "./save-button.js";
import { Toolbar } from "./toolbar.js";

export function Example() {
  const [api] = useState(createMachineApi);
  const form = useForm(machineEditor, api);
  return (
    <form onSubmit={handleSubmit(form)} aria-label="Machine">
      <Toolbar form={form} refresh={api.refresh} />
      <form.TextField name="name" label="Name" />
      <form.TextField name="region" label="Region" />
      <DiskList form={form} />
      <SaveButton form={form} />
    </form>
  );
}
