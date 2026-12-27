import { createFieldState, createForm, define } from "../index.js";
import { type StoreBinding, withFeatures, withHistory, withPersist, withStore } from "../plugins.js";
import { version } from "./solid.js";

// A form with the feature steps, for its jsdom, server rendering and hydration tests.

export interface Profile {
  name: string;
  city: string;
}

/** A store as an app would have it, which counts what it is asked for. */
export function createStore(start: Profile) {
  let value = start;
  const listeners = new Set<() => void>();
  const sent: Profile[] = [];
  const change = (next: Profile) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const binding: StoreBinding<Profile> = {
    get: () => value,
    set(next) {
      sent.push(next);
      change(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { binding, sent, change, listeners, read: () => value };
}

/** Storage with one draft in it. */
export function createStorage(draft: Partial<Profile>) {
  const items = new Map([["draft", JSON.stringify(draft)]]);
  const reads: string[] = [];
  return {
    items,
    reads,
    getItem(key: string) {
      reads.push(key);
      return items.get(key) ?? null;
    },
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

export interface EditorProps {
  readonly store: StoreBinding<Profile>;
  readonly storage: ReturnType<typeof createStorage>;
}

const profile = withFeatures(
  define((_props: EditorProps) => ({ defaultValues: { name: "", city: "" }, onSubmit: async (values) => values.name })),
  withPersist(({ storage }: EditorProps) => ({ key: "draft", storage })),
  withHistory(),
  withStore(({ store }: EditorProps) => store),
);
export const createProfile = (props: EditorProps) => createForm(profile, { store: props.store, storage: props.storage });

export function NameApp(props: EditorProps) {
  const form = createProfile(props);
  const name = createFieldState(form.field("name"));
  return <output>{name().value}</output>;
}

/** What the server renders for `NameApp` when the store has "Ada". */
export const nameHtml = {
  "2": "<output _hk=1>Ada</output>",
  "1.9": '<output data-hk="00">Ada</output>',
  "1.8": '<output data-hk="0-0">Ada</output>',
}[version];
