import { type FormOf, type SubmitStatus, useSubmitStatus } from "@lunarhue/forms-react";
import type { machineEditor } from "./editor.js";

const saveText: Record<SubmitStatus<unknown>["status"], string> = {
  idle: "",
  submitting: "Saving…",
  succeeded: "Machine saved",
  invalid: "Fix the marked fields and save again",
  rejected: "The server refused this machine. Check the marked fields.",
  cancelled: "",
  failed: "Could not reach the server. Try again.",
};

export function SaveButton({ form }: { readonly form: FormOf<typeof machineEditor> }) {
  const { status } = useSubmitStatus(form);
  return (
    <div>
      <button type="submit" disabled={status === "submitting"}>Save machine</button>
      <p role="status">{saveText[status]}</p>
    </div>
  );
}
