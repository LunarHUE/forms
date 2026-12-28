import { createSignal, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  createFieldState,
  createForm,
  define,
  type DefinedForm,
  field as declareField,
  pipe,
  type SolidHeadlessForm,
  type StateHandle,
  validate,
  withFields,
  withValidation,
} from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createEffect } from "./solid.js";

interface Values {
  name: string;
  age: number;
}

interface Save {
  readonly values: Values;
  readonly done: (result: string) => void;
  readonly fail: (error: unknown) => void;
}

interface ContactDefinition {
  readonly definition: DefinedForm<Values, Values, { name: string }, Promise<string>>;
  readonly saves: Save[];
}

const saveIn = (saves: Save[]) => (values: Values) => new Promise<string>((done, fail) => void saves.push({ values, done, fail }));

/** A definition whose saves are settled by hand, in `saves`. */
function defineContact(): ContactDefinition {
  const saves: Save[] = [];
  return { definition: define(({ name }: { name: string }) => ({ defaultValues: { name, age: 36 }, onSubmit: saveIn(saves) })), saves };
}

const required = (value: string) => (value ? undefined : { message: "Required" });

/** `defineContact` that checks the name on a submit. */
function defineChecked(check = required): ContactDefinition {
  const saves: Save[] = [];
  const definition = pipe(define, withFields, withValidation)(({ name }: { name: string }) => ({
    fields: { name: declareField("", validate(check)), age: declareField(36) },
    defaultValues: { name },
    onSubmit: saveIn(saves),
  }));
  return { definition, saves };
}

interface TextFieldProps {
  readonly handle: StateHandle<string>;
}

function TextField(props: TextFieldProps) {
  const field = createFieldState(props.handle);
  return (
    <>
      <input
        name={props.handle.key}
        value={field().value}
        onInput={(event) => props.handle.setValue(event.currentTarget.value)}
        onBlur={() => props.handle.setTouched()}
      />
      <span class="flags">{`${field().dirty ? "dirty" : "clean"} ${field().touched ? "touched" : "untouched"}`}</span>
      <span class="errors">{field().errors.map(({ message }) => message).join(", ")}</span>
    </>
  );
}

interface NumberFieldProps {
  readonly handle: StateHandle<number>;
}

function NumberField(props: NumberFieldProps) {
  const field = createFieldState(props.handle);
  return (
    <input
      name={props.handle.key}
      type="number"
      value={field().value}
      onInput={(event) => props.handle.setValue(event.currentTarget.valueAsNumber)}
    />
  );
}

interface ContactProps {
  readonly definition: ContactDefinition["definition"];
  readonly name: string;
  readonly onForm: (form: SolidHeadlessForm<Values, string>) => void;
}

function Contact(props: ContactProps) {
  const form = createForm(props.definition, { name: props.name });
  props.onForm(form);
  const result = () => {
    const status = form.status();
    return status.status === "succeeded" ? status.result : "";
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <TextField handle={form.field("name")} />
      <NumberField handle={form.field("age")} />
      <output>{form.status().status}</output>
      <p>{result()}</p>
      <button type="button" onClick={() => form.reset()}>
        Reset
      </button>
    </form>
  );
}

const text = (host: ParentNode, selector: string) => getAs(host, selector, HTMLElement).textContent;

const press = (host: ParentNode) =>
  getAs(host, "form", HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

/** Fires a submit event and waits until the form's `onSubmit` runs. */
async function submitThrough(host: ParentNode, saves: readonly Save[]) {
  const count = saves.length;
  press(host);
  await vi.waitFor(() => expect(saves).toHaveLength(count + 1));
  await settle();
}

function mountContact(name = "Ada", contact = defineContact()) {
  let form: SolidHeadlessForm<Values, string> | undefined;
  const { host, dispose } = mount(() => (
    <Contact definition={contact.definition} name={name} onForm={(made) => (form = made)} />
  ));
  if (!form) throw new Error("The form was not created.");
  return { host, dispose, form, saves: contact.saves };
}

describe("fields", () => {
  it("shows the state's values and writes typed edits to it", async () => {
    const { host, form } = mountContact();
    const name = get(host, '[name="name"]');
    const age = get(host, '[name="age"]');
    expect([name.value, age.value, text(host, ".flags")]).toEqual(["Ada", "36", "clean untouched"]);

    typeText(name, "Grace");
    typeText(age, "37");
    name.dispatchEvent(new Event("blur"));
    expect(form.get().values).toEqual({ name: "Grace", age: 37 });
    await settle();
    expect(text(host, ".flags")).toBe("dirty touched");

    form.field("name").setValue((previous) => `${previous} Hopper`);
    await settle();
    expect(name.value).toBe("Grace Hopper");
    expect(get(host, '[name="name"]')).toBe(name);
  });

  it("wakes only the readers of what changed", async () => {
    const { definition, saves } = defineContact();
    const runs = { name: 0, age: 0, status: 0 };
    let form: SolidHeadlessForm<Values, string> | undefined;
    mount(() => {
      const made = createForm(definition, { name: "Ada" });
      form = made;
      const readers = { name: createFieldState(made.field("name")), age: createFieldState(made.field("age")), status: made.status };
      for (const key of ["name", "age", "status"] as const) {
        createEffect(
          () => {
            runs[key]++;
            return readers[key]();
          },
          () => {},
        );
      }
      return null;
    });
    await settle();
    expect(runs).toEqual({ name: 1, age: 1, status: 1 });

    form?.field("name").setValue("Grace");
    await settle();
    expect(runs).toEqual({ name: 2, age: 1, status: 1 });
    form?.field("name").setValue("Grace");
    await settle();
    expect(runs).toEqual({ name: 2, age: 1, status: 1 });

    void form?.submit();
    await vi.waitFor(() => expect(saves).toHaveLength(1));
    await settle();
    expect(runs).toEqual({ name: 2, age: 1, status: 2 });
  });

  it("shows an effect that reads two fields each commit whole", async () => {
    const { definition } = defineContact();
    const seen: string[] = [];
    let form: SolidHeadlessForm<Values, string> | undefined;
    mount(() => {
      const made = createForm(definition, { name: "Ada" });
      form = made;
      const name = createFieldState(made.field("name"));
      const age = createFieldState(made.field("age"));
      createEffect(() => `${name().value} ${age().value}`, (value) => void seen.push(value));
      return null;
    });
    await settle();
    form?.run(() => {
      form?.field("name").setValue("Grace");
      form?.field("age").setValue(37);
    });
    await settle();
    form?.reset();
    await settle();
    expect(seen).toEqual(["Ada 36", "Grace 37", "Ada 36"]);
  });

  it("unsubscribes a field that unmounts, and keeps its value", async () => {
    const { definition } = defineContact();
    const [shown, setShown] = createSignal(true);
    let live = 0;
    let form: SolidHeadlessForm<Values, string> | undefined;
    const { host } = mount(() => {
      const made = createForm(definition, { name: "Ada" });
      form = made;
      const name = made.field("name");
      const counted: StateHandle<string> = {
        ...name,
        subscribe(listener) {
          const unsubscribe = name.subscribe(listener);
          live++;
          return () => {
            live--;
            unsubscribe();
          };
        },
      };
      return (
        <Show when={shown()}>
          <TextField handle={counted} />
        </Show>
      );
    });
    expect(live).toBe(1);
    typeText(get(host, "input"), "Grace");
    setShown(false);
    await settle();
    expect(host.querySelector("input")).toBeNull();
    expect(live).toBe(0);

    form?.field("name").setValue("Lin");
    setShown(true);
    await settle();
    expect(get(host, "input").value).toBe("Lin");
    expect(live).toBe(1);
  });
});

describe("submit", () => {
  it("sends the values and shows the status and result", async () => {
    const { host, saves } = mountContact();
    expect(text(host, "output")).toBe("idle");
    typeText(get(host, '[name="name"]'), "Grace");
    await submitThrough(host, saves);
    expect(text(host, "output")).toBe("submitting");
    expect(saves[0]?.values).toEqual({ name: "Grace", age: 36 });

    saves[0]?.done("saved");
    await vi.waitFor(() => expect(text(host, "output")).toBe("succeeded"));
    expect(text(host, "p")).toBe("saved");
  });

  it("shows a failed save and can retry", async () => {
    const { host, form, saves } = mountContact();
    const error = new Error("offline");
    await submitThrough(host, saves);
    saves[0]?.fail(error);
    await vi.waitFor(() => expect(text(host, "output")).toBe("failed"));
    expect(form.status()).toMatchObject({ status: "failed", error });

    await submitThrough(host, saves);
    saves[1]?.done("saved");
    await vi.waitFor(() => expect(text(host, "output")).toBe("succeeded"));
  });
});

describe("validation", () => {
  it("shows the issue instead of saving, then saves the corrected values", async () => {
    const { host, saves } = mountContact("", defineChecked());
    press(host);
    await vi.waitFor(() => expect(text(host, "output")).toBe("invalid"));
    expect(text(host, ".errors")).toBe("Required");
    expect(saves).toEqual([]);

    typeText(get(host, '[name="name"]'), "Grace");
    typeText(get(host, '[name="age"]'), "37");
    await submitThrough(host, saves);
    expect(text(host, ".errors")).toBe("");
    expect(saves[0]?.values).toEqual({ name: "Grace", age: 37 });
    saves[0]?.done("saved");
    await vi.waitFor(() => expect(text(host, "output")).toBe("succeeded"));
    expect(saves).toHaveLength(1);
  });

  it("keeps the issues of two forms apart, also when one unmounts", async () => {
    const contact = defineChecked();
    const first = mountContact("", contact);
    const second = mountContact("", contact);
    press(first.host);
    await vi.waitFor(() => expect(text(first.host, "output")).toBe("invalid"));
    expect(text(first.host, ".errors")).toBe("Required");
    expect([text(second.host, "output"), text(second.host, ".errors")]).toEqual(["idle", ""]);

    press(second.host);
    await vi.waitFor(() => expect(text(second.host, "output")).toBe("invalid"));
    first.dispose();
    expect(text(second.host, ".errors")).toBe("Required");
    typeText(get(second.host, '[name="name"]'), "Lin");
    await submitThrough(second.host, contact.saves);
    expect(text(second.host, ".errors")).toBe("");
    expect(contact.saves.map(({ values }) => values.name)).toEqual(["Lin"]);
  });

  it("doesn't check a form that has unmounted", async () => {
    const check = vi.fn<typeof required>(required);
    const { dispose, form } = mountContact("", defineChecked(check));
    dispose();
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(check).not.toHaveBeenCalled();
  });
});

describe("reset", () => {
  it("restores the inputs and drops the pending save's late result", async () => {
    const { host, form, saves } = mountContact();
    const name = get(host, '[name="name"]');
    typeText(name, "Grace");
    name.dispatchEvent(new Event("blur"));
    await submitThrough(host, saves);
    const attempt = form.submit();

    getAs(host, "button", HTMLButtonElement).click();
    await settle();
    expect([name.value, text(host, ".flags"), text(host, "output")]).toEqual(["Ada", "clean untouched", "idle"]);
    saves[0]?.done("late");
    expect(await attempt).toMatchObject({ status: "cancelled" });
    await settle();
    expect([text(host, "output"), text(host, "p")]).toEqual(["idle", ""]);
  });
});

describe("instances", () => {
  it("keeps two forms of one definition apart", async () => {
    const contact = defineContact();
    const first = mountContact("Ada", contact);
    const second = mountContact("Lin", contact);
    typeText(get(first.host, '[name="name"]'), "Grace");
    await settle();
    expect(get(second.host, '[name="name"]').value).toBe("Lin");

    await submitThrough(first.host, contact.saves);
    expect(text(second.host, "output")).toBe("idle");
    await submitThrough(second.host, contact.saves);
    first.dispose();
    contact.saves[1]?.done("saved");
    await vi.waitFor(() => expect(text(second.host, "output")).toBe("succeeded"));
    expect(contact.saves.map(({ values }) => values.name)).toEqual(["Grace", "Lin"]);
  });
});

describe("unmount", () => {
  it("cancels the pending save, ignores its late result and refuses later submits", async () => {
    const { host, dispose, form, saves } = mountContact();
    await submitThrough(host, saves);
    const attempt = form.submit();
    dispose();
    expect(await attempt).toEqual({ status: "cancelled", intent: undefined });
    saves[0]?.done("late");
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(saves).toHaveLength(1);
  });

  it("ignores a save that fails late", async () => {
    const { host, dispose, form, saves } = mountContact();
    await submitThrough(host, saves);
    const attempt = form.submit();
    dispose();
    saves[0]?.fail(new Error("late"));
    expect(await attempt).toMatchObject({ status: "cancelled" });
  });
});
