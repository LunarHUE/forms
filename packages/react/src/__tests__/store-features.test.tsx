import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, useSyncExternalStore } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import {
  define,
  each,
  field,
  pipe,
  type StoreBinding,
  useFieldState,
  useForm,
  useRows,
  withFeatures,
  withFields,
  withHistory,
  withPersist,
  withRebase,
  rebaseRows,
  withRows,
  withStore,
} from "../index.js";

// `useForm` with the feature steps. All of it runs under StrictMode, which connects each form twice.

interface Profile {
  name: string;
  city: string;
}

function createStore(start: Profile) {
  let value = start;
  const listeners = new Set<() => void>();
  const set = vi.fn<(next: Profile) => void>((next) => { change(next); });
  const change = (next: Profile) => {
    value = next;
    for (const listener of listeners) listener();
  };
  const binding: StoreBinding<Profile> = {
    get: () => value,
    set,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { binding, set, change, listeners, read: () => value };
}

const ada: Profile = { name: "Ada", city: "London" };
const grace: Profile = { name: "Grace", city: "New York" };

interface EditorProps {
  readonly id: string;
  readonly store: StoreBinding<Profile>;
}

const profile = withFeatures(
  define((_props: EditorProps) => ({ defaultValues: { name: "", city: "" }, onSubmit: async (values) => values.name })),
  withHistory(),
  withStore(({ store }: EditorProps) => store),
);

function Editor(props: EditorProps) {
  const { id } = props;
  const form = useForm(profile, props);
  const name = useFieldState(form.field("name"));
  const { canUndo } = useSyncExternalStore(form.history.status.subscribe, form.history.status.get, form.history.status.get);
  return (
    <>
      <input aria-label={id} value={name.value} onChange={(event) => form.field("name").setValue(event.target.value)} />
      <button type="button" disabled={!canUndo} onClick={() => form.history.undo()}>{`Undo ${id}`}</button>
    </>
  );
}

const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const names = () => screen.getAllByRole("listitem").map((item) => item.textContent);
const type = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };

it("keeps two forms of one definition on their own stores, and stops each with its component", () => {
  const [one, two] = [createStore(ada), createStore(grace)];
  const ui = (both: boolean) => (
    <>
      {both && <Editor id="one" store={one.binding} />}
      <Editor id="two" store={two.binding} />
    </>
  );
  const { rerender, unmount } = render(ui(true));
  expect([valueOf("one"), valueOf("two")]).toEqual(["Ada", "Grace"]);
  expect([one.listeners.size, two.listeners.size]).toEqual([1, 1]);

  type("one", "Lin");
  expect(one.read()).toEqual({ name: "Lin", city: "London" });
  expect(one.set).toHaveBeenCalledTimes(1);
  expect(valueOf("two")).toBe("Grace");
  act(() => { two.change(ada); });
  expect([valueOf("one"), valueOf("two")]).toEqual(["Lin", "Ada"]);
  expect(two.set).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("Undo one"));
  expect([valueOf("one"), one.read().name]).toEqual(["Ada", "Ada"]);
  expect(screen.getByText<HTMLButtonElement>("Undo one").disabled).toBe(true);

  rerender(ui(false));
  expect([one.listeners.size, two.listeners.size]).toEqual([0, 1]);
  act(() => { two.change(grace); });
  expect(valueOf("two")).toBe("Grace");
  unmount();
  expect(two.listeners.size).toBe(0);
});

it("lets go of the store while an Activity hides the form, and catches up after", () => {
  const store = createStore(ada);
  const ui = (mode: "visible" | "hidden") => <Activity mode={mode}><Editor id="name" store={store.binding} /></Activity>;
  const { rerender } = render(ui("visible"));
  rerender(ui("hidden"));
  expect(store.listeners.size).toBe(0);
  act(() => { store.change(grace); });
  rerender(ui("visible"));
  expect(store.listeners.size).toBe(1);
  expect(valueOf("name")).toBe("Grace");
  expect(store.set).not.toHaveBeenCalled();
});

it("hydrates with the store's values, and restores a draft only after", async () => {
  const items = new Map([["draft", JSON.stringify({ name: "Draft" })]]);
  const storage = {
    getItem: vi.fn<(key: string) => string | null>((key) => items.get(key) ?? null),
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  const store = createStore(ada);
  const drafted = withFeatures(define({ defaultValues: { name: "", city: "" } }), withPersist({ key: "draft", storage }), withStore(store.binding));
  function App() {
    const form = useForm(drafted);
    return <output>{useFieldState(form.field("name")).value}</output>;
  }
  const html = renderToString(<App />);
  expect(html).toBe("<output>Ada</output>");
  expect(storage.getItem).not.toHaveBeenCalled();
  expect(store.listeners.size).toBe(0);

  const host = document.createElement("div");
  host.innerHTML = html;
  const failed = vi.fn<(error: unknown) => void>();
  const root = await act(async () => hydrateRoot(host, <App />, { onRecoverableError: failed }));
  expect(failed).not.toHaveBeenCalled();
  expect(host.textContent).toBe("Draft");
  expect(store.read()).toEqual({ name: "Draft", city: "London" });
  act(() => { root.unmount(); });
  expect(store.listeners.size).toBe(0);
});

it("undoes a removed row and rebases a form with rows", () => {
  const team = withFeatures(
    pipe(define, withFields, withRows)({
      fields: { title: field(""), members: each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id }) },
      defaultValues: { members: [{ id: "a", name: "Ada" }, { id: "b", name: "Bob" }] },
    }),
    withHistory(),
    withRebase(rebaseRows),
  );
  function App() {
    const form = useForm(team);
    const members = form.rows("members");
    const rows = useRows(members);
    return (
      <>
        <output>{useFieldState(form.field("title")).value}</output>
        <ul>{rows.map((row) => <li key={row.id}><button type="button" onClick={() => members.remove(row)}>{members.field(row, "name").get().value}</button></li>)}</ul>
        <button type="button" onClick={() => form.history.undo()}>Undo</button>
        <button type="button" onClick={() => form.rebase({ ...form.get().values, title: "Lab" }, () => "take")}>Load</button>
      </>
    );
  }
  render(<App />);
  const bob = screen.getByText("Bob").parentElement;
  fireEvent.click(screen.getByText("Ada"));
  expect(names()).toEqual(["Bob"]);
  fireEvent.click(screen.getByText("Undo"));
  expect(names()).toEqual(["Ada", "Bob"]);
  expect(screen.getByText("Bob").parentElement).toBe(bob);
  fireEvent.click(screen.getByText("Load"));
  expect(screen.getByRole("status").textContent).toBe("Lab");
});
