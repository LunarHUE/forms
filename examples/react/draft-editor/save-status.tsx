import { type AutosaveStatus, type FormOf, useSelector, useSubmitStatus } from "@lunarhue/forms-react";
import type { draftEditor } from "./editor.js";

const autosaveText: Record<AutosaveStatus["status"], string> = {
  idle: "No changes yet",
  pending: "Unsaved changes",
  saving: "Saving…",
  saved: "All changes saved",
  refused: "Not saved. Check the fields above.",
  failed: "Could not reach the server. Your text is still in this browser.",
};

export function SaveStatus({ form }: { readonly form: FormOf<typeof draftEditor> }) {
  const autosave = useSelector(form.autosave.status, ({ status }) => status);
  const submission = useSubmitStatus(form);
  const publishing = submission.status === "submitting" && submission.intent.action === "publish";
  const published = submission.status === "succeeded" && submission.intent.action === "publish";
  return (
    <div role="status">
      <p>{autosaveText[autosave]}</p>
      {publishing && <p>Publishing…</p>}
      {published && <p>Published. Later edits are saved as a draft.</p>}
    </div>
  );
}
