import {
  createForm,
  createSelection,
  define,
  field,
  handleSubmit,
  pipe,
  validate,
  withBaselineOnSubmit,
  withFeatures,
  withFields,
  withUI,
  withValidation,
} from "@lunarhue/forms-solid";
import { Show } from "solid-js";
import { Checkbox, TextField } from "./fields.js";

interface Profile {
  displayName: string;
  bio: string;
  newsletter: boolean;
}

const savedProfile: Profile = {
  displayName: "Ada Lovelace",
  bio: "Writes programs for machines that don't exist yet.",
  newsletter: true,
};

// Stands in for a request.
const saveProfile = async (_profile: Profile) => {
  await new Promise((resolve) => setTimeout(resolve, 500));
};

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));
const maxLength = (length: number) =>
  validate((value: string) => (value.length <= length ? undefined : { message: `Use at most ${length} characters` }));

const defineForm = pipe(define, withFields, withValidation, withUI({ fields: { TextField, Checkbox } }));

const editProfile = withFeatures(
  defineForm(({ profile }: { profile: Profile }) => ({
    fields: {
      displayName: field("", required),
      bio: field("", maxLength(160)),
      newsletter: field(false),
    },
    defaultValues: profile,
    onSubmit: (values) => saveProfile(values),
  })),
  // What was saved becomes the baseline, so the form is clean again and a later reset returns to it.
  withBaselineOnSubmit(),
);

export function Example() {
  const form = createForm(editProfile, { profile: savedProfile });
  const hasErrors = createSelection(form, (state) => Object.keys(state.errors).length > 0);
  const dirty = createSelection(form, (state) => Object.keys(state.dirty).length > 0);
  const status = () => form.status().status;
  const locked = () => !dirty() || status() === "submitting";

  return (
    <form novalidate onSubmit={handleSubmit(form)}>
      <h2>Edit profile</h2>
      <form.TextField name="displayName" label="Display name" autocomplete="name" required />
      <form.TextField name="bio" label="Bio" multiline />
      <form.Checkbox name="newsletter" label="Email me product news" />
      <button type="submit" disabled={locked()}>
        Save
      </button>
      <button type="button" disabled={locked()} onClick={() => form.reset()}>
        Discard changes
      </button>
      <p role="status">
        {status() === "invalid" && hasErrors()
          ? "Check the highlighted fields before saving."
          : dirty() ? "You have unsaved changes." : status() === "succeeded" ? "Profile saved." : ""}
      </p>
      <Show when={status() === "failed"}>
        <p role="alert">Your profile wasn't saved. Try again.</p>
      </Show>
    </form>
  );
}
