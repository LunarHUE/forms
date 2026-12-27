import { useForm, useWebSubmit } from "@lunarhue/forms-react";
import { draftEditor } from "./editor.js";
import { SaveStatus } from "./save-status.js";

function PostEditor({ id }: { readonly id: string }) {
  const form = useForm(draftEditor, { id });
  const { handleSubmit, submitProps } = useWebSubmit(form, { fallback: { action: "draft" } });
  return (
    <form onSubmit={handleSubmit} aria-label="Post">
      <form.TextField name="title" label="Title" />
      <form.TextField name="body" label="Body" multiline />
      <button {...submitProps({ action: "draft" })}>Save draft</button>
      <button {...submitProps({ action: "publish" })}>Publish</button>
      <button type="button" onClick={() => form.reset({ values: { title: "", body: "" } })}>Clear</button>
      <SaveStatus form={form} />
    </form>
  );
}

/** The key gives each post a form of its own. */
export function Example({ postId = "first-post" }: { readonly postId?: string }) {
  return <PostEditor key={postId} id={postId} />;
}
