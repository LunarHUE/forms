import { beforeEach, expect, it } from "vitest";
import { Show } from "solid-js";
import {
  configOption,
  createFieldState,
  createForm,
  createSubmissionEngine,
  define,
  latestWins,
  withEngine,
  type ConfigOption,
  type SolidHeadlessForm,
  type StateHandle,
  type SubmissionEngine,
} from "../index.js";
import { App, saves, type ContactForm } from "./define-app.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createSignal } from "#solid";
import { createEffect } from "./solid.js";

// `createForm` with `define`, all through the package's entry.

beforeEach(() => {
  saves.length = 0;
});

/** Lets a submission reach or leave `onSubmit`, and Solid show it. */
async function submitted() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
}

function mountApp() {
  let made: ContactForm | undefined;
  const { host, dispose } = mount(() => <App onForm={(form) => (made = form)} />);
  if (!made) throw new Error("No form is mounted.");
  const submit = async () => {
    getAs(host, "form", HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await submitted();
  };
  return { host, dispose, form: made, submit, status: () => getAs(host, "output", HTMLElement).textContent };
}

it("edits and submits with the instance's props", async () => {
  const { host, form, submit, status } = mountApp();
  expect([get(host, "input").value, status()]).toEqual(["Ada", "idle"]);
  typeText(get(host, "input"), "Grace");
  await submit();
  expect(status()).toBe("submitting");
  expect(saves.map(({ text }) => text)).toEqual(["1: Grace"]);
  saves[0]?.done("saved");
  await submitted();
  expect(status()).toBe("saved");
  form.reset();
  await settle();
  expect([get(host, "input").value, status()]).toEqual(["Ada", "idle"]);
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
  let form: SolidHeadlessForm<{ name: string }, number> | undefined;
  mount(() => {
    form = createForm(labelled);
    return null;
  });
  form?.field("name").setValue("Grace");
  expect(await form?.submit()).toMatchObject({ status: "succeeded", result: 5 });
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
  let attempts = 0;
  const latest = withEngine(latestEngine(() => { attempts += 1; }))({
    defaultValues: { name: "Ada" },
    onSubmit: async (values) => values.name,
  });
  let form: SolidHeadlessForm<{ name: string }, string> | undefined;
  const { dispose } = mount(() => {
    form = createForm(latest);
    return null;
  });
  const first = form?.submit();
  form?.field("name").setValue("Grace");
  expect(await form?.submit()).toMatchObject({ status: "succeeded", result: "Grace" });
  expect(await first).toMatchObject({ status: "cancelled" });
  await settle();
  expect(form?.status()).toMatchObject({ status: "succeeded" });
  const pending = form?.submit();
  dispose();
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await form?.submit()).toMatchObject({ status: "cancelled" });
  expect(attempts).toBe(3);
});

it("cancels the pending submission with its owner and refuses later ones", async () => {
  const { dispose, form, submit } = mountApp();
  await submit();
  const pending = form.submit();
  expect(saves[0]?.signal.aborted).toBe(false);
  dispose();
  expect(saves[0]?.signal.aborted).toBe(true);
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  expect(saves).toHaveLength(1);
});

it("runs an effect once for a commit that changes two fields", async () => {
  const seen: string[] = [];
  let form: ContactForm | undefined;
  function Page() {
    return (
      <App
        onForm={(made) => {
          form = made;
          const name = createFieldState(made.field("name"));
          const email = createFieldState(made.field("email"));
          createEffect(
            () => `${name().value} ${email().value}`,
            (text) => {
              seen.push(text);
            },
          );
        }}
      />
    );
  }
  mount(() => <Page />);
  form?.run(() => {
    form?.field("name").setValue("Grace");
    form?.field("email").setValue("g@example.com");
  });
  await settle();
  form?.reset();
  await settle();
  expect(seen).toEqual(["Ada ", "Grace g@example.com", "Ada "]);
});

it("updates a field for its own value, flags and errors only", async () => {
  const seen: string[] = [];
  const { form } = mountApp();
  mount(() => {
    for (const key of ["name", "email"] as const) {
      const state = createFieldState(form.field(key));
      createEffect(state, ({ value, dirty, touched, errors }) => {
        seen.push([key, value, dirty && "dirty", touched && "touched", ...errors.map(({ message }) => message)].filter(Boolean).join(" "));
      });
    }
    return null;
  });
  expect(seen.splice(0)).toEqual(["name Ada", "email"]);
  form.field("name").setValue("Grace");
  await settle();
  form.field("name").setTouched();
  await settle();
  form.field("name").setErrors({ message: "Taken" });
  await settle();
  expect(seen).toEqual(["name Grace dirty", "name Grace dirty touched", "name Grace dirty touched Taken"]);
});

/** `handle` with a count of its live listeners. */
function counted(handle: StateHandle<string>) {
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

function Shown(props: { readonly handle: StateHandle<string> }) {
  const state = createFieldState(props.handle);
  return <p>{state().value}</p>;
}

it("follows another handle under a keyed Show, leaves the old one, and stops with its owner", async () => {
  const { form } = mountApp();
  const name = counted(form.field("name"));
  const email = counted(form.field("email"));
  const [handle, setHandle] = createSignal<StateHandle<string>>(name.handle);
  const { host, dispose } = mount(() => (
    <Show when={handle()} keyed>
      {(current: StateHandle<string>) => <Shown handle={current} />}
    </Show>
  ));
  const shown = () => getAs(host, "p", HTMLElement).textContent;
  expect([shown(), name.live.count, email.live.count]).toEqual(["Ada", 1, 0]);
  setHandle(() => email.handle);
  await settle();
  expect([shown(), name.live.count, email.live.count]).toEqual(["", 0, 1]);
  form.field("email").setValue("a@example.com");
  await settle();
  expect(shown()).toBe("a@example.com");
  dispose();
  expect(email.live.count).toBe(0);
});

it("reads the current state with no owner, and subscribes to nothing", () => {
  const { form } = mountApp();
  const name = counted(form.field("name"));
  const state = createFieldState(name.handle);
  form.field("name").setValue("Grace");
  expect(state().value).toBe("Grace");
  expect(name.live.count).toBe(0);
});
