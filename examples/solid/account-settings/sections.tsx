import { createSelection, useFormContext } from "@lunarhue/forms-solid";
import { accountSettings } from "./form.js";

export function ProfileSection() {
  const form = useFormContext(accountSettings);
  return (
    <fieldset>
      <legend>Profile</legend>
      <form.TextField name="displayName" label="Display name" autocomplete="name" />
      <form.TextField name="email" label="Email" type="email" autocomplete="email" />
    </fieldset>
  );
}

export function NotificationsSection() {
  const form = useFormContext(accountSettings);
  return (
    <fieldset>
      <legend>Email notifications</legend>
      <form.CheckboxField name="productUpdates" label="Product updates" />
      <form.CheckboxField name="weeklyDigest" label="Weekly digest" />
    </fieldset>
  );
}

/** Updates only when the display name changes. */
export function ProfilePreview() {
  const form = useFormContext(accountSettings);
  const displayName = createSelection(form, (state) => state.values.displayName);
  return <p>Teammates see you as <strong>{displayName().trim() || "Unnamed"}</strong>.</p>;
}
