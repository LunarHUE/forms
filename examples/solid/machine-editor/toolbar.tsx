import { createSelection, type FormOf } from "@lunarhue/forms-solid";
import type { machineEditor } from "./editor.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly loading: boolean;
  readonly onLoad: () => void;
}

export function Toolbar(props: Props) {
  const { form } = props;
  const canUndo = createSelection(form.history.status, (status) => status.canUndo);
  const canRedo = createSelection(form.history.status, (status) => status.canRedo);
  const saving = () => form.status().status === "submitting";
  return (
    <div>
      <button type="button" disabled={!canUndo()} onClick={() => form.history.undo()}>Undo</button>
      <button type="button" disabled={!canRedo()} onClick={() => form.history.redo()}>Redo</button>
      <button type="button" disabled={props.loading || saving()} onClick={() => props.onLoad()}>Load server changes</button>
    </div>
  );
}
