// Render from part of a form's state. Subscribe passes its child an accessor of that part.
import { createForm, define, field, handleSubmit, pipe, Subscribe, textProps, withFields } from "@lunarhue/forms-solid";

const defineForm = pipe(define, withFields);

const post = defineForm({
  fields: { text: field("") },
  onSubmit: async (values) => {
    const response = await fetch("/api/posts", { method: "POST", body: JSON.stringify(values) });
    if (!response.ok) throw new Error("Could not publish the post.");
  },
});

export default function Post() {
  const form = createForm(post);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.Field name="text">{(text) => <textarea {...textProps(text)} aria-label="Post" />}</form.Field>

      <Subscribe source={form} select={({ values }) => values.text.length}>
        {(length) => <p>{length()} characters</p>}
      </Subscribe>

      <Subscribe source={form.status} select={({ status }) => status === "submitting"}>
        {(submitting) => <button type="submit" disabled={submitting()}>{submitting() ? "Publishing" : "Publish"}</button>}
      </Subscribe>
    </form>
  );
}
