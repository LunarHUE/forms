// Keep a form's values in step with a Solid signal, in both directions.
//
// This is for Solid 2, whose `createEffect` takes what to read and then what to do. On Solid 1,
// import the form functions from "@lunarhue/forms-solid/v1" and write the effect with Solid's `on`:
//
//   createEffect(on(profile, notify));
//
// The rest is the same. Solid 2 holds a write to the signal until the next flush, and Solid 1
// applies it at once. `withStore` works with both.
import { createForm, define, field, pipe, textProps, withFeatures, withFields, withStore } from "@lunarhue/forms-solid";
import { createEffect, createRoot, createSignal, untrack } from "solid-js";

interface Profile {
  name: string;
  city: string;
}

const [profile, setProfile] = createSignal<Profile>({ name: "Ada", city: "London" });

// Tells the mounted forms of each change. One effect here serves them all, since a form subscribes
// inside an effect of its own, where newer versions of Solid 2 refuse to make another.
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };
createRoot(() => { createEffect(profile, notify); });

const defineForm = pipe(define, withFields);

const profileForm = defineForm({ fields: { name: field(""), city: field("") } });

// The form starts with the signal's value, not the defaults above.
const syncedForm = withFeatures(
  profileForm,
  withStore({
    get: () => untrack(profile),
    set: (values: Profile) => { setProfile(values); },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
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
