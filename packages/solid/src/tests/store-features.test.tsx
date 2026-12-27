import { expect, it } from "vitest";
import { createFieldState, createForm, define } from "../index.js";
import { withFeatures, withPersist, withStore } from "../plugins.js";
import { getAs, mount, settle } from "./dom.js";
import { createEffect, Errored } from "./solid.js";
import { createProfile, createStorage, createStore, type EditorProps } from "./store-features-app.js";

// `createForm` with the feature steps.

const ada = { name: "Ada", city: "London" };
const grace = { name: "Grace", city: "New York" };

/** Mounts one editor. `seen` has what an effect that reads two fields saw. */
function mountEditor(props: EditorProps) {
  let made: ReturnType<typeof createProfile> | undefined;
  const seen: string[] = [];
  const { host, dispose } = mount(() => {
    const form = createProfile(props);
    made = form;
    const [name, city] = [createFieldState(form.field("name")), createFieldState(form.field("city"))];
    createEffect(() => `${name().value}, ${city().value}`, (text) => { seen.push(text); });
    return <output>{name().value}</output>;
  });
  if (!made) throw new Error("The form was not created.");
  return { form: made, seen, dispose, shown: () => getAs(host, "output", HTMLElement).textContent };
}

it("keeps two forms of one definition on their own stores, and stops each with its owner", async () => {
  const [one, two] = [createStore(ada), createStore(grace)];
  const [first, second] = [one, two].map(({ binding }) => mountEditor({ store: binding, storage: createStorage({}) }));
  if (!first || !second) throw new Error("Not mounted.");
  await settle();
  expect([first.shown(), second.shown()]).toEqual(["Ada", "Grace"]);
  first.form.field("name").setValue("Lin");
  await settle();
  expect([first.shown(), one.read().name, second.shown()]).toEqual(["Lin", "Lin", "Grace"]);
  expect(one.sent).toHaveLength(1);

  // The effect never sees one new field with the other's old value.
  one.change(grace);
  await settle();
  first.form.history.undo();
  await settle();
  expect(first.seen).toEqual(["Ada, London", "Lin, London", "Grace, New York", "Lin, London"]);
  expect(one.sent).toHaveLength(2);

  first.dispose();
  expect([one.listeners.size, two.listeners.size]).toEqual([0, 1]);
  two.change(ada);
  await settle();
  expect(second.shown()).toBe("Ada");
  second.dispose();
  expect(two.listeners.size).toBe(0);
});

it("saves the draft when its owner is disposed", async () => {
  const storage = createStorage({ name: "Draft" });
  const { form, shown, dispose } = mountEditor({ store: createStore(ada).binding, storage });
  await settle();
  expect(shown()).toBe("Draft");
  form.field("name").setValue("Lin");
  dispose();
  expect(storage.items.get("draft")).toBe('{"name":"Lin","city":"London"}');
});

it("shows what a store throws on subscribe in the error boundary, and stops the rest", async () => {
  const store = createStore(ada);
  const storage = createStorage({ name: "Draft" });
  const broken = withFeatures(
    define({ defaultValues: { name: "", city: "" } }),
    withPersist({ key: "draft", storage }),
    withStore({ ...store.binding, subscribe: () => { throw new Error("no store"); } }),
  );
  function Broken() {
    createForm(broken);
    return null;
  }
  const { host } = mount(() => <Errored fallback={(error) => <p>{String(error())}</p>}><Broken /></Errored>);
  await settle();
  expect(getAs(host, "p", HTMLElement).textContent).toBe("Error: no store");
  expect(storage.reads).toEqual([]);
});
