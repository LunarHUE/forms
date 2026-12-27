import { define, field, pipe, withAutosave, withFeatures, withFields, withPersist, withSubmission, withUI } from "@lunarhue/forms-solid";
import { loadPost, savePost, type SaveIntent } from "./api.js";
import { draftKey, draftStorage, dropPublishedDraft } from "./draft-storage.js";
import { TextField } from "./text-field.js";

interface PostProps {
  readonly id: string;
}

const defineForm = pipe(define, withFields, withSubmission<SaveIntent>(), withUI({ fields: { TextField } }));

const editor = defineForm(({ id }: PostProps) => ({
  fields: { title: field(""), body: field("") },
  defaultValues: loadPost(id),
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
    await savePost(id, post, intent, signal);
    if (intent.action === "publish") dropPublishedDraft(id, post);
  },
}));

export const draftEditor = withFeatures(
  editor,
  withPersist(({ id }: PostProps) => ({ key: draftKey(id), storage: draftStorage })),
  withAutosave({ wait: 800, args: { action: "draft" } }),
);
