import { createForm, createWebSubmit } from "@lunarhue/forms-solid";
import { Show } from "solid-js";
import { draftEditor } from "./editor.js";
import { SaveStatus } from "./save-status.js";

function PostEditor(props: { readonly id: string }) {
  const form = createForm(draftEditor, { id: props.id });
  const { handleSubmit, submitProps } = createWebSubmit(form, { fallback: { action: "draft" } });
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

/** `keyed` gives each post a form of its own. */
export function Example(props: { readonly postId?: string }) {
  return <Show when={props.postId ?? "first-post"} keyed>{(id) => <PostEditor id={id} />}</Show>;
}
