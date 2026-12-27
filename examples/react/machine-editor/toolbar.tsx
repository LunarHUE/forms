import { type FormOf, useSelector, useSubmitStatus } from "@lunarhue/forms-react";
import type { machineEditor } from "./editor.js";

interface Props {
  readonly form: FormOf<typeof machineEditor>;
  readonly loading: boolean;
  readonly onLoad: () => void;
}

export function Toolbar({ form, loading, onLoad }: Props) {
  const canUndo = useSelector(form.history.status, (status) => status.canUndo);
  const canRedo = useSelector(form.history.status, (status) => status.canRedo);
  const saving = useSubmitStatus(form).status === "submitting";
  return (
    <div>
      <button type="button" disabled={!canUndo} onClick={() => form.history.undo()}>Undo</button>
      <button type="button" disabled={!canRedo} onClick={() => form.history.redo()}>Redo</button>
      <button type="button" disabled={loading || saving} onClick={onLoad}>Load server changes</button>
    </div>
  );
}
