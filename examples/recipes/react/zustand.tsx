// Pass your existing Zustand store to makeProfileEditor once, outside render.
import { define, field, pipe, textProps, useForm, withFeatures, withFields, withStore } from "@lunarhue/forms-react";

interface Profile {
  name: string;
  city: string;
}

// The subset of a Zustand store used here. The store holds just the profile.
interface ProfileStore {
  getState: () => Profile;
  setState: (values: Profile) => void;
  subscribe: (listener: () => void) => () => void;
}

const defineForm = pipe(define, withFields);
const profile = defineForm({ fields: { name: field(""), city: field("") } });

export function makeProfileEditor(store: ProfileStore) {
  const syncedProfile = withFeatures(
    profile,
    withStore({ get: store.getState, set: store.setState, subscribe: store.subscribe }),
  );

  return function ProfileEditor() {
    const form = useForm(syncedProfile);
    return (
      <>
        <form.Field name="name">{(name) => <input {...textProps(name)} aria-label="Name" />}</form.Field>
        <form.Field name="city">{(city) => <input {...textProps(city)} aria-label="City" />}</form.Field>
        <button type="button" onClick={() => store.setState({ ...store.getState(), city: "Paris" })}>Move to Paris</button>
      </>
    );
  };
}
