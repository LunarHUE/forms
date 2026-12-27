import { define, field, pipe, withAutosave, withFeatures, withFields, withPersist, withSubmission, withUI } from "@lunarhue/forms-solid";
import { savePost, type SaveIntent } from "./api.js";
import { TextField } from "./text-field.js";

const defineForm = pipe(define, withFields, withSubmission<SaveIntent>(), withUI({ fields: { TextField } }));

const editor = defineForm({
  fields: { title: field(""), body: field("") },
  onSubmit: async (post, { intent, reject, signal }) => {
    // A draft may be incomplete, so only publishing checks it.
    if (intent.action === "publish") {
      const title = post.title.trim() ? undefined : { message: "Add a title before publishing." };
      const body = post.body.trim() ? undefined : { message: "Write something before publishing." };
      if (title || body) {
        reject({ title, body });
        return;
      }
    }
    await savePost(post, intent, signal);
  },
});

export const draftEditor = withFeatures(
  editor,
  withPersist("example:post-draft"),
  withAutosave({ wait: 800, args: { action: "draft" } }),
);
