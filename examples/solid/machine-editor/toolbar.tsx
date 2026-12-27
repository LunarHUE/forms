import { createSelection, type FormOf } from "@lunarhue/forms-solid";
import { createSignal } from "solid-js";
import type { MachineApi } from "./api.js";
import type { machineEditor } from "./editor.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly refresh: MachineApi["refresh"];
}

export function Toolbar(props: Props) {
  const { form } = props;
  const canUndo = createSelection(form.history.status, (status) => status.canUndo);
  const canRedo = createSelection(form.history.status, (status) => status.canRedo);
  const [message, setMessage] = createSignal("");

  const loadChanges = async () => {
    setMessage("Loading server changes…");
    const incoming = await props.refresh();
    const { taken, kept } = form.rebase(incoming, ({ dirty }) => (dirty ? "keep" : "take"));
    setMessage(`Server values taken: ${taken.length}. Your edits kept: ${kept.length}.`);
  };

  return (
    <div>
      <button type="button" disabled={!canUndo()} onClick={() => form.history.undo()}>Undo</button>
      <button type="button" disabled={!canRedo()} onClick={() => form.history.redo()}>Redo</button>
      <button type="button" onClick={() => void loadChanges()}>Load server changes</button>
      <p role="status">{message()}</p>
    </div>
  );
}
