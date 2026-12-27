// Save drafts in storage of your own. `withPersist` takes any object with
// `getItem`, `setItem` and `removeItem`. This one drops drafts after a day.
import { define, field, pipe, withFeatures, withFields, withPersist, type StorageLike } from "@lunarhue/forms-core";

const day = 24 * 60 * 60 * 1000;

// Each entry is `<expiry>:<value>`.
const expiringStorage: StorageLike = {
  getItem(key) {
    const entry = localStorage.getItem(key);
    if (entry === null) return null;
    const split = entry.indexOf(":");
    if (Number(entry.slice(0, split)) > Date.now()) return entry.slice(split + 1);
    localStorage.removeItem(key);
    return null;
  },
  setItem: (key, value) => localStorage.setItem(key, `${Date.now() + day}:${value}`),
  removeItem: (key) => localStorage.removeItem(key),
};

const defineForm = pipe(define, withFields);

const note = defineForm({
  fields: { title: field(""), text: field("") },
});

export const savedNote = withFeatures(note, withPersist({ key: "note-draft", storage: expiringStorage }));
