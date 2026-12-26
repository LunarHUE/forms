import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, StrictMode, useEffect, useSyncExternalStore } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { type ConfigOption, configOption, define, type HeadlessForm, type StateHandle, useForm } from "./index.js";
import { settle } from "./test/helpers.js";

// `useForm` with the standalone `define`, all through the package's entry.

interface Values {
  readonly name: string;
}

/** Each submission that reached `onSubmit`, settled by hand. */
const saves: { readonly text: string; readonly signal: { readonly aborted: boolean }; readonly done: (result: string) => void }[] = [];
/** The form each `Contact` committed last. */
let current: HeadlessForm<Values, string> | undefined;

beforeEach(() => {
  saves.length = 0;
  current = undefined;
});

const contact = define((props: { readonly id: number; readonly name: string }) => ({
  defaultValues: { name: props.name },
  onSubmit: (values, { props: { id }, signal }) =>
    new Promise<string>((done) => {
      saves.push({ text: `${id}: ${values.name}`, signal, done });
    }),
}));

function TextField({ handle }: { readonly handle: StateHandle<string> }) {
  const { value } = useSyncExternalStore(handle.subscribe, handle.get, handle.get);
  return <input aria-label="name" value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Contact({ definition, name }: { readonly definition?: typeof contact; readonly name: string }) {
  const form = useForm(definition ?? contact, { id: 1, name });
  const status = useSyncExternalStore(form.status.subscribe, form.status.get, form.status.get);
  useEffect(() => {
    current = form;
  }, [form]);
  return (
    <form
      aria-label="contact"
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <TextField handle={form.field("name")} />
      <output>{status.status === "succeeded" ? status.result : status.status}</output>
    </form>
  );
}

const input = () => screen.getByLabelText<HTMLInputElement>("name");
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const status = () => screen.getByRole("status").textContent;

async function submit() {
  fireEvent.submit(screen.getByLabelText("contact"));
  await act(settle);
}

/** The form that is on screen. */
function mounted() {
  if (!current) throw new Error("No form is mounted.");
  return current;
}

it("edits and submits with the instance's props", async () => {
  const { rerender } = render(<Contact name="Ada" />);
  type("Grace");
  const form = mounted();
  rerender(<Contact name="ignored" />);
  expect([input().value, mounted()]).toEqual(["Grace", form]);
  await submit();
  expect(status()).toBe("submitting");
  expect(saves.map(({ text }) => text)).toEqual(["1: Grace"]);
  saves[0]?.done("saved");
  await act(settle);
  expect(status()).toBe("saved");
});

it("mounts a definition with a custom option", async () => {
  interface Label extends ConfigOption {
    readonly label: (values: this["~form"]["input"]) => string;
  }
  const labelled = configOption<Label>("label")(define)({
    defaultValues: { name: "Ada" },
    onSubmit: (values) => values.name.length,
    label: (values) => values.name,
  });
  let form: HeadlessForm<Values, number> | undefined;
  function Page() {
    const made = useForm(labelled);
    useEffect(() => {
      form = made;
    }, [made]);
    return <TextField handle={made.field("name")} />;
  }
  render(<Page />);
  type("Grace");
  expect(await act(() => form?.submit())).toMatchObject({ status: "succeeded", result: 5 });
});

it("cancels the pending submission on unmount and refuses later ones", async () => {
  const { unmount } = render(<Contact name="Ada" />);
  await submit();
  const form = mounted();
  const pending = form.submit();
  expect(saves[0]?.signal.aborted).toBe(false);
  unmount();
  expect(saves[0]?.signal.aborted).toBe(true);
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  expect(saves).toHaveLength(1);
});

const page = (mode: "visible" | "hidden") => (
  <Activity mode={mode}>
    <Contact name="Ada" />
  </Activity>
);

it("keeps the edits while an Activity hides it, and submits again once shown", async () => {
  const { rerender } = render(page("visible"));
  type("Grace");
  await submit();
  rerender(page("hidden"));
  expect(saves[0]?.signal.aborted).toBe(true);
  expect(await mounted().submit()).toMatchObject({ status: "cancelled" });
  rerender(page("visible"));
  expect([input().value, status()]).toEqual(["Grace", "idle"]);
  await submit();
  expect(saves.map(({ text }) => text)).toEqual(["1: Grace", "1: Grace"]);
});

it("makes a new form for another definition and cancels the old one", async () => {
  const { rerender } = render(<Contact name="Ada" />);
  type("Grace");
  await submit();
  const old = mounted();
  const reloaded = define((props: { readonly id: number; readonly name: string }) => ({
    defaultValues: { name: `new ${props.name}` },
    onSubmit: (values) => Promise.resolve(values.name),
  }));
  rerender(<Contact definition={reloaded} name="Ada" />);
  expect(input().value).toBe("new Ada");
  expect(saves[0]?.signal.aborted).toBe(true);
  expect(await old.submit()).toMatchObject({ status: "cancelled" });
  await submit();
  expect(status()).toBe("new Ada");
});

it("renders on the server and hydrates", async () => {
  const app = (
    <StrictMode>
      <Contact name="Ada" />
    </StrictMode>
  );
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(app);
  expect(input().value).toBe("Ada");
  const served = input();
  const onRecoverableError = vi.fn<(error: unknown) => void>();
  const root = await act(() => hydrateRoot(container, app, { onRecoverableError }));
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(input()).toBe(served);
  type("Grace");
  await submit();
  expect(saves.map(({ text }) => text)).toEqual(["1: Grace"]);
  act(() => root.unmount());
  container.remove();
});
