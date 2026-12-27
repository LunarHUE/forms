// Keep a form's values in step with a Solid signal, in both directions.
import { createForm, define, field, pipe, textProps, withFeatures, withFields, withStore } from "@lunarhue/forms-solid";
import { createEffect, createRoot, createSignal, untrack } from "solid-js";

interface Profile {
  name: string;
  city: string;
}

const [profile, setProfile] = createSignal<Profile>({ name: "Ada", city: "London" });

const defineForm = pipe(define, withFields);

const profileForm = defineForm({ fields: { name: field(""), city: field("") } });

// The form starts with the signal's value, not the defaults above.
const syncedForm = withFeatures(
  profileForm,
  withStore({
    get: () => untrack(profile),
    set: (values: Profile) => { setProfile(values); },
    // The root keeps the effect running until the form unsubscribes.
    subscribe: (listener) => createRoot((dispose) => {
      createEffect(profile, () => { listener(); });
      return dispose;
    }),
  }),
);

export default function ProfileEditor() {
  const form = createForm(syncedForm);
  return (
    <>
      <form.Field name="name">{(control) => <input {...textProps(control)} aria-label="Name" />}</form.Field>
      <form.Field name="city">{(control) => <input {...textProps(control)} aria-label="City" />}</form.Field>
      <p>In the signal: {profile().name}, {profile().city}</p>
      <button type="button" onClick={() => setProfile((current) => ({ ...current, city: "Paris" }))}>Move to Paris</button>
    </>
  );
}
