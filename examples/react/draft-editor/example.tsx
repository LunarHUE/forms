import { useForm, useWebSubmit } from "@lunarhue/forms-react";
import { draftEditor } from "./editor.js";
import { SaveStatus } from "./save-status.js";

export function Example() {
  const form = useForm(draftEditor);
  const { handleSubmit, submitProps } = useWebSubmit(form, { fallback: { action: "draft" } });
  return (
    <form onSubmit={handleSubmit} aria-label="Post">
      <form.TextField name="title" label="Title" />
      <form.TextField name="body" label="Body" multiline />
      <button {...submitProps({ action: "draft" })}>Save draft</button>
      <button {...submitProps({ action: "publish" })}>Publish</button>
      <button type="button" onClick={() => form.reset()}>Clear</button>
      <SaveStatus form={form} />
    </form>
  );
}
