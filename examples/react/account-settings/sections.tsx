import { useFormContext, useSelector } from "@lunarhue/forms-react";
import { accountSettings } from "./form.js";

export function ProfileSection() {
  const form = useFormContext(accountSettings);
  return (
    <fieldset>
      <legend>Profile</legend>
      <form.TextField name="displayName" label="Display name" autoComplete="name" />
      <form.TextField name="email" label="Email" type="email" autoComplete="email" />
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

/** Renders only when the display name changes. */
export function ProfilePreview() {
  const form = useFormContext(accountSettings);
  const displayName = useSelector(form, (state) => state.values.displayName);
  return <p>Teammates see you as <strong>{displayName.trim() || "Unnamed"}</strong>.</p>;
}
