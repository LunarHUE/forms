import { type AutosaveStatus, createSelection, type FormOf } from "@lunarhue/forms-solid";
import { Show } from "solid-js";
import type { draftEditor } from "./editor.js";

const autosaveText: Record<AutosaveStatus["status"], string> = {
  idle: "No changes yet",
  pending: "Unsaved changes",
  saving: "Saving…",
  saved: "All changes saved",
  refused: "Not saved. Check the fields above.",
  failed: "Could not reach the server. Your text is still in this browser.",
};

export function SaveStatus(props: { readonly form: FormOf<typeof draftEditor> }) {
  const { form } = props;
  const autosave = createSelection(form.autosave.status, ({ status }) => status);
  const publishing = createSelection(form.status, (now) => now.status === "submitting" && now.intent.action === "publish");
  const published = createSelection(form.status, (now) => now.status === "succeeded" && now.intent.action === "publish");
  return (
    <div role="status">
      <p>{autosaveText[autosave()]}</p>
      <Show when={publishing()}><p>Publishing…</p></Show>
      <Show when={published()}><p>Published. Later edits are saved as a draft.</p></Show>
    </div>
  );
}
