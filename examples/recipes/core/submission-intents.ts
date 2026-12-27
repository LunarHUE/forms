// Tell `onSubmit` which button was pressed. `form.submit()` saves a draft, and
// `form.submit({ action: "publish" })` publishes.
// Use `withSubmission` instead when `onSubmit` also needs `reject`.
import { define, field, pipe, withFields, withIntent } from "@lunarhue/forms-core";

interface SaveIntent {
  action: "draft" | "publish";
}

const defineForm = pipe(define, withFields, withIntent<SaveIntent>());

export const post = defineForm({
  fields: { title: field(""), body: field("") },
  submitDefaults: { action: "draft" },
  onSubmit: async (values, { intent, signal }) => {
    await fetch(`/api/posts/${intent.action}`, { method: "POST", body: JSON.stringify(values), signal });
  },
});
