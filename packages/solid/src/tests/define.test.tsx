import { beforeEach, expect, it } from "vitest";
import { configOption, createForm, define, type ConfigOption, type SolidHeadlessForm } from "../index.js";
import { App, createState, saves, type ContactForm } from "./define-app.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createEffect } from "./solid.js";

// `createForm` with the standalone `define`, all through the package's entry.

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
          const name = createState(made.field("name"));
          const email = createState(made.field("email"));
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
