import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, StrictMode, Suspense, use, useEffect, useSyncExternalStore } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import {
  type ConfigOption,
  configOption,
  createSubmissionEngine,
  define,
  type HeadlessForm,
  latestWins,
  type StateHandle,
  type SubmissionEngine,
  useFieldState,
  useForm,
  withEngine,
} from "../index.js";
import { type Commits, settle, useCommits } from "./helpers.js";

// `useForm` with `define`, all through the package's entry.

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
  const { value } = useFieldState(handle);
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

/** Core's own parts as an engine of the app's: a new submission cancels the pending one, and `started` counts the attempts. */
const latestEngine = (started: () => void): SubmissionEngine => (hooks) => {
  const engine = latestWins(createSubmissionEngine)(hooks);
  return {
    submit(intent) {
      started();
      return engine.submit(intent);
    },
    cancel: () => engine.cancel(),
  };
};

it("submits through an engine given with withEngine", async () => {
  const started = vi.fn<() => void>();
  const latest = withEngine(latestEngine(started))((props: { readonly id: number; readonly name: string }) => ({
    defaultValues: { name: props.name },
    onSubmit: (values, { signal }) =>
      new Promise<string>((done) => {
        saves.push({ text: values.name, signal, done });
      }),
  }));
  const { unmount } = render(<Contact definition={latest} name="Ada" />);
  await submit();
  type("Grace");
  await submit();
  expect(saves.map(({ text, signal }) => [text, signal.aborted])).toEqual([["Ada", true], ["Grace", false]]);
  saves[1]?.done("saved");
  await act(settle);
  expect(status()).toBe("saved");
  await submit();
  const form = mounted();
  unmount();
  expect(saves[2]?.signal.aborted).toBe(true);
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  expect(started).toHaveBeenCalledTimes(3);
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

const profile = define({ defaultValues: { name: "Ada", email: "ada@lab" } });
type Profile = HeadlessForm<{ name: string; email: string }, undefined>;

const commits: Commits = new Map();
let edited: Profile | undefined;

function Shown({ label, handle }: { readonly label: string; readonly handle: StateHandle<string> }) {
  useCommits(commits, label);
  const { value, dirty, touched, errors } = useFieldState(handle);
  const flags = [dirty && "dirty", touched && "touched", ...errors.map(({ message }) => message)].filter(Boolean);
  return <p aria-label={label}>{[value, ...flags].join(" ")}</p>;
}

/** `handle` with a count of its live listeners. */
function counted<T>(handle: StateHandle<T>) {
  const live = { count: 0 };
  const subscribe: typeof handle.subscribe = (listener) => {
    live.count++;
    const stop = handle.subscribe(listener);
    return () => {
      live.count--;
      stop();
    };
  };
  return { live, handle: { ...handle, subscribe } };
}

const text = (label: string) => screen.getByLabelText(label).textContent;

/** Mounts `profile` and returns its form. */
function mountProfile() {
  let form: Profile | undefined;
  function Page() {
    const made = useForm(profile);
    useEffect(() => {
      form = made;
    }, [made]);
    return null;
  }
  render(<Page />);
  if (!form) throw new Error("No form is mounted.");
  return form;
}

it("renders a field again for its own value, flags and errors only", () => {
  const form = mountProfile();
  render(
    <>
      <Shown label="name" handle={form.field("name")} />
      <Shown label="email" handle={form.field("email")} />
    </>,
  );
  commits.clear();
  act(() => form.field("name").setValue("Grace"));
  expect(text("name")).toBe("Grace dirty");
  act(() => form.field("name").setTouched());
  act(() => form.field("name").setErrors({ message: "Taken" }));
  expect([text("name"), text("email")]).toEqual(["Grace dirty touched Taken", "ada@lab"]);
  expect(Object.fromEntries(commits)).toEqual({ name: 3 });
  act(() => form.reset());
  expect(text("name")).toBe("Ada");
});

it("follows another handle, leaves the old one, and stops on unmount", () => {
  const form = mountProfile();
  const name = counted(form.field("name"));
  const email = counted(form.field("email"));
  const { rerender, unmount } = render(<Shown label="field" handle={name.handle} />);
  expect([name.live.count, email.live.count]).toEqual([1, 0]);
  rerender(<Shown label="field" handle={email.handle} />);
  expect(text("field")).toBe("ada@lab");
  expect([name.live.count, email.live.count]).toEqual([0, 1]);
  commits.clear();
  act(() => form.field("name").setValue("Grace"));
  expect(commits.size).toBe(0);
  act(() => form.field("email").setValue("grace@lab"));
  expect(text("field")).toBe("grace@lab dirty");
  unmount();
  expect(email.live.count).toBe(0);
});

/** Set by a test to hold back the hydration of `Late`. */
let held: Promise<void> | undefined;

function Late({ form }: { readonly form: Profile }) {
  if (held) use(held);
  return <Shown label="late" handle={form.field("name")} />;
}

function LatePage() {
  const form = useForm(profile);
  useEffect(() => {
    edited = form;
  }, [form]);
  return (
    <Suspense fallback={null}>
      <Late form={form} />
    </Suspense>
  );
}

it("hydrates a field that was edited before with what the server rendered, then shows the edit", async () => {
  held = undefined;
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<LatePage />);
  const served = screen.getByLabelText("late");
  let release: (() => void) | undefined;
  held = new Promise((resolve) => {
    release = resolve;
  });
  const onRecoverableError = vi.fn<(error: unknown) => void>();
  const root = await act(async () => hydrateRoot(container, <LatePage />, { onRecoverableError }));
  act(() => edited?.field("name").setValue("Grace"));
  expect(text("late")).toBe("Ada");
  await act(async () => release?.());
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(screen.getByLabelText("late")).toBe(served);
  expect(text("late")).toBe("Grace dirty");
  act(() => root.unmount());
  container.remove();
});
