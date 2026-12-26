import { createSignal, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import type { MountFormOptions } from "../../../core/src/define/headless.js";
import { field as declareField, validate } from "../../../core/src/fields/field.js";
import type { StateHandle } from "../../../core/src/internal/field-handle.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateFields } from "../../../core/src/validation/run.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createHeadlessForm, createSource, type SolidForm } from "./headless-form.js";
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

/** A definition whose saves are settled by hand, in `saves`. */
function defineContact() {
  const saves: Save[] = [];
  const definition = defineForm(({ name }: { name: string }) => ({
    defaultValues: { name, age: 36 },
    onSubmit: (values) => new Promise<string>((done, fail) => void saves.push({ values, done, fail })),
  }));
  return { definition, saves };
}

type Check = MountFormOptions<Values, { name: string }, string>["validate"];

const fields = { name: declareField("", validate((value: string) => (value ? undefined : { message: "Required" }))) };
const checkName: Check = (form) => validateFields(form, fields);

interface TextFieldProps {
  readonly handle: StateHandle<string>;
}

function TextField(props: TextFieldProps) {
  const field = createSource(props.handle);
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
  const field = createSource(props.handle);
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
  readonly definition: ReturnType<typeof defineContact>["definition"];
  readonly name: string;
  readonly check: Check;
  readonly onForm: (form: SolidForm<Values, string>) => void;
}

function Contact(props: ContactProps) {
  const form = createHeadlessForm(
    { definition: props.definition, engine: createSubmissionEngine, validate: props.check },
    { name: props.name },
  );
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

function mountContact(name = "Ada", contact = defineContact(), check?: Check) {
  let form: SolidForm<Values, string> | undefined;
  const { host, dispose } = mount(() => (
    <Contact definition={contact.definition} name={name} check={check} onForm={(made) => (form = made)} />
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
    let form: SolidForm<Values, string> | undefined;
    mount(() => {
      const made = createHeadlessForm({ definition, engine: createSubmissionEngine }, { name: "Ada" });
      form = made;
      const readers = { name: createSource(made.field("name")), age: createSource(made.field("age")), status: made.status };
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
    let form: SolidForm<Values, string> | undefined;
    mount(() => {
      const made = createHeadlessForm({ definition, engine: createSubmissionEngine }, { name: "Ada" });
      form = made;
      const name = createSource(made.field("name"));
      const age = createSource(made.field("age"));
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
    let form: SolidForm<Values, string> | undefined;
    const { host } = mount(() => {
      const made = createHeadlessForm({ definition, engine: createSubmissionEngine }, { name: "Ada" });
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
    const { host, saves } = mountContact("", defineContact(), checkName);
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
    const contact = defineContact();
    const first = mountContact("", contact, checkName);
    const second = mountContact("", contact, checkName);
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
    const check = vi.fn<NonNullable<Check>>(checkName);
    const { dispose, form } = mountContact("", defineContact(), check);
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
