import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode, Suspense, use, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkboxProps,
  define,
  each,
  errorId,
  field,
  fieldset,
  type FieldsetView,
  type FieldView,
  fieldTiming,
  type HeadlessForm,
  type MountedForm,
  pipe,
  type TextFieldView,
  textProps,
  useForm,
  useRows,
  validate,
  withFields,
  withRows,
  withTimedValidation,
} from "./index.js";
import { type Commits, useCommits } from "./__tests__/helpers.js";

interface Values {
  name: string;
  nickname?: string;
  bio: string;
  agree: boolean;
}
type Form = MountedForm<HeadlessForm<Values, undefined>>;
const defaultValues: Values = { name: "Ada", bio: "Math", agree: false };
const contact = define({ defaultValues });

const onForm = vi.fn<(form: Form) => void>();
beforeEach(() => onForm.mockReset());
const form = () => {
  const made = onForm.mock.lastCall?.[0];
  if (!made) throw new Error("No form is mounted.");
  return made;
};

// No `<form>` and no web submit.
function Contact() {
  const made = useForm(contact);
  return (
    <>
      <made.Field name="name">{(name) => <input {...textProps(name, { id: "name" })} aria-label="name" />}</made.Field>
      <made.Field name="nickname">{(nickname) => <input {...textProps(nickname)} aria-label="nickname" />}</made.Field>
      <made.Field name="bio">{(bio) => <textarea {...textProps(bio)} aria-label="bio" />}</made.Field>
      <made.Field name="agree">{(agree) => <input {...checkboxProps(agree)} aria-label="agree" />}</made.Field>
      <button type="button" onClick={() => onForm(made)}>form</button>
    </>
  );
}
const input = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const expose = () => fireEvent.click(screen.getByText("form"));

/** Shows the value of a field, by its name or its handle. */
function Value({ name, own }: { readonly name: "name" | "bio"; readonly own?: boolean }) {
  const made = useForm(contact);
  return own ? (
    <made.Field field={made.field(name)}>{({ value }) => <output>{value}</output>}</made.Field>
  ) : (
    <made.Field name={name}>{({ value }) => <output>{value}</output>}</made.Field>
  );
}
const text = () => screen.getByRole("status").textContent;

describe("form.Field", () => {
  it("passes the field's state, its handle and the handle's members", () => {
    const seen: unknown[] = [];
    function Page() {
      const made = useForm(contact);
      return (
        <made.Field name="name">
          {(name) => (
            <button
              type="button"
              onClick={() => {
                seen.push([name.key, name.value, name.dirty, name.touched, name.errors, name.handle === made.field("name")]);
                name.setValue("Grace");
                name.setTouched();
                name.setErrors({ message: "Taken" });
              }}
            >
              edit
            </button>
          )}
        </made.Field>
      );
    }
    render(<Page />);
    fireEvent.click(screen.getByText("edit"));
    fireEvent.click(screen.getByText("edit"));
    expect(seen).toEqual([
      ["name", "Ada", false, false, [], true],
      ["name", "Grace", true, true, [{ message: "Taken" }], true],
    ]);
  });

  it("is one component for the life of the form, and renders only its own field again", () => {
    const commits: Commits = new Map();
    const components = new Set<unknown>();
    function Shown({ name, children }: { readonly name: string; readonly children?: ReactNode }) {
      useCommits(commits, name);
      return <>{children}</>;
    }
    function Page({ render: count }: { readonly render: number }) {
      const made = useForm(contact);
      return (
        <Shown name="page">
          <made.Field name="name">{(name) => <Shown name="name"><input {...textProps(name)} aria-label="name" /></Shown>}</made.Field>
          <made.Field name="bio">{(bio) => <Shown name="bio">{bio.value}</Shown>}</made.Field>
          <button type="button" onClick={() => components.add(made.Field)}>{`read ${count}`}</button>
        </Shown>
      );
    }
    const { rerender } = render(<Page render={1} />);
    const element = input("name");
    fireEvent.click(screen.getByText("read 1"));
    commits.clear();
    fireEvent.change(element, { target: { value: "Grace" } });
    expect(Object.fromEntries(commits)).toEqual({ name: 1 });
    rerender(<Page render={2} />);
    fireEvent.click(screen.getByText("read 2"));
    expect([components.size, input("name") === element, element.value]).toEqual([1, true, "Grace"]);
  });

  it("follows another name or handle", () => {
    const { rerender } = render(<Value name="name" />);
    expect(text()).toBe("Ada");
    rerender(<Value name="bio" />);
    expect(text()).toBe("Math");
    rerender(<Value name="name" own />);
    expect(text()).toBe("Ada");
  });

  it("binds the fields of rows and nested fieldsets by their handles", () => {
    const team = pipe(define, withFields, withRows)({
      fields: {
        address: fieldset({ city: field("Oslo") }),
        members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }),
      },
      defaultValues: { members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
    });
    const read = vi.fn<(values: unknown) => void>();
    function Team() {
      const made = useForm(team);
      const members = made.rows("members");
      const rows = useRows(members);
      return (
        <>
          {rows.map((row, index) => (
            <made.Field key={row.id} field={members.field(row, "email")}>
              {(email) => <input {...textProps(email)} aria-label={`email ${index}`} />}
            </made.Field>
          ))}
          <made.Field field={made.field("address").field("city")}>{(city) => <input {...textProps(city)} aria-label="city" />}</made.Field>
          <button type="button" onClick={() => read([made.get().values, members.get().rows.map((row) => members.field(row, "email").get().touched)])}>read</button>
        </>
      );
    }
    render(<Team />);
    fireEvent.change(input("email 1"), { target: { value: "c" } });
    fireEvent.blur(input("email 1"));
    fireEvent.change(input("city"), { target: { value: "Bergen" } });
    fireEvent.click(screen.getByText("read"));
    const values = { address: { city: "Bergen" }, members: [{ id: 1, email: "a" }, { id: 2, email: "c" }] };
    expect(read.mock.calls).toEqual([[[values, [false, true]]]]);
  });

  it("subscribes a fieldset's view to the group, and each child only where a Field reads it", () => {
    const address = fieldset({ street: field("Main"), city: field("Oslo") });
    const customer = pipe(define, withFields)({ fields: { name: field("Ada"), address } });
    const commits: Commits = new Map();
    const subscribed = vi.fn<(key: string) => void>();
    const Text = ({ field: view, label }: { readonly field: FieldView<string>; readonly label: string }) => {
      useCommits(commits, label);
      return <input {...textProps(view)} aria-label={label} />;
    };
    /** Reads the group's state, and takes the handle of a child without rendering it. */
    const Summary = ({ view }: { readonly view: FieldsetView<typeof address> }) => {
      useCommits(commits, "group");
      const street = view.field("street");
      return <output>{`${street.key} ${view.value.city} ${view.dirty}`}</output>;
    };
    function Page() {
      const made = useForm(customer);
      const group = made.field("address");
      // The same function on each render, since another one subscribes again.
      const [spied] = useState(() => {
        const watch = <H extends { readonly key: string; subscribe(this: void, listener: () => void): () => void }>(handle: H): H => ({
          ...handle,
          subscribe: (listener: () => void) => {
            subscribed(handle.key);
            return handle.subscribe(listener);
          },
        });
        const street = watch(group.field("street"));
        const cityHandle = watch(group.field("city"));
        const children = new Map<string, object>([["street", street], ["city", cityHandle]]);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        return { ...watch(group), field: ((key: string) => children.get(key)) as typeof group.field };
      });
      return (
        <>
          <made.Field field={spied}>{(view) => <Summary view={view} />}</made.Field>
          <made.Field field={spied.field("city")}>{(view) => <Text field={view} label="city" />}</made.Field>
          <made.Field name="name">{(view) => <Text field={view} label="name" />}</made.Field>
        </>
      );
    }
    render(<Page />);
    expect(new Set(subscribed.mock.calls.map(([key]) => key))).toEqual(new Set(["address", "city"]));
    expect(text()).toBe("street Oslo false");
    commits.clear();
    fireEvent.change(input("name"), { target: { value: "Grace" } });
    expect(Object.fromEntries(commits)).toEqual({ name: 1 });
    commits.clear();
    fireEvent.change(input("city"), { target: { value: "Bergen" } });
    expect(Object.fromEntries(commits)).toEqual({ group: 1, city: 1 });
    expect(text()).toBe("street Bergen true");
  });
});

describe("textProps and checkboxProps", () => {
  it.each([null, undefined])("shows %s as unchecked without writing a default", (initial) => {
    const defaults: { agree: boolean | null | undefined } = { agree: initial };
    const definition = define({ defaultValues: defaults });
    function Page() {
      const made = useForm(definition);
      return <made.Field name="agree">{(view) => (
        <input {...checkboxProps(view)} aria-label="agree" data-value={String(view.value)} />
      )}</made.Field>;
    }
    render(<Page />);
    expect(input("agree").checked).toBe(false);
    expect(input("agree").dataset.value).toBe(String(initial));
    fireEvent.click(input("agree"));
    expect(input("agree").dataset.value).toBe("true");
  });

  it("bind text, a missing value, a textarea and a checkbox both ways", () => {
    render(<Contact />);
    expose();
    expect([input("name").value, input("nickname").value, input("bio").value]).toEqual(["Ada", "", "Math"]);
    expect([input("agree").type, input("agree").checked]).toEqual(["checkbox", false]);
    fireEvent.change(input("name"), { target: { value: "Grace" } });
    fireEvent.change(input("nickname"), { target: { value: "Ace" } });
    fireEvent.change(input("bio"), { target: { value: "Navy" } });
    fireEvent.click(input("agree"));
    expect(form().get().values).toEqual({ name: "Grace", nickname: "Ace", bio: "Navy", agree: true });
    act(() => form().reset());
    expect([input("name").value, input("nickname").value, input("bio").value, input("agree").checked]).toEqual(["Ada", "", "Math", false]);
  });

  it("mark a blurred field touched in a form without timed checks", () => {
    render(<Contact />);
    expose();
    fireEvent.blur(input("agree"));
    expect([form().field("agree").get().touched, form().field("name").get().touched]).toEqual([true, false]);
  });

  it("link the errors only while there are some", () => {
    render(<Contact />);
    expose();
    const aria = (name: string) => [input(name).getAttribute("aria-invalid"), input(name).getAttribute("aria-describedby")];
    expect([input("name").id, aria("name")]).toEqual(["name", ["false", null]]);
    act(() => {
      form().field("name").setErrors({ message: "Taken" });
      form().field("agree").setErrors({ message: "Required" });
    });
    expect([aria("name"), aria("agree")]).toEqual([["true", errorId("name")], ["true", errorId(input("agree").id)]]);
    act(() => form().field("name").setErrors([]));
    expect(aria("name")).toEqual(["false", null]);
  });

  it("run the first check of a timed form on blur", () => {
    const signup = pipe(define, withFields, withTimedValidation(fieldTiming()))({
      fields: { name: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
    });
    function Signup() {
      const made = useForm(signup);
      return <made.Field name="name">{(name) => <input {...textProps(name)} aria-label="name" />}</made.Field>;
    }
    render(<Signup />);
    expect(input("name").getAttribute("aria-invalid")).toBe("false");
    fireEvent.blur(input("name"));
    expect(input("name").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(input("name"), { target: { value: "Ada" } });
    expect(input("name").getAttribute("aria-invalid")).toBe("false");
  });

  it("give a field the same ref on each render, and don't search for textareas on the client", () => {
    const query = vi.spyOn(document, "querySelectorAll");
    const refs = new Set<unknown>();
    function Page() {
      const made = useForm(contact);
      return (
        <made.Field name="name">
          {(name) => {
            const props = textProps(name);
            return <input {...props} aria-label="name" onFocus={() => refs.add(props.ref)} />;
          }}
        </made.Field>
      );
    }
    render(<Page />);
    expect(query.mock.calls.filter(([selector]) => selector === "textarea")).toEqual([]);
    query.mockRestore();
    fireEvent.focus(input("name"));
    fireEvent.change(input("name"), { target: { value: "Grace" } });
    fireEvent.focus(input("name"));
    expect(refs.size).toBe(1);
  });
});

/** Puts the server's HTML of `page` in the document. What it returns hydrates it, and fails on a mismatch. */
function serve(page: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(page);
  return async () => {
    const onRecoverableError = vi.fn<(error: unknown) => void>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(async () => hydrateRoot(container, page, { onRecoverableError }));
    expect([onRecoverableError.mock.calls, consoleError.mock.calls]).toEqual([[], []]);
    consoleError.mockRestore();
    return () => {
      act(() => root.unmount());
      container.remove();
    };
  };
}

const waiting: { promise: Promise<void> | undefined } = { promise: undefined };
function Area({ view }: { readonly view: TextFieldView }) {
  if (waiting.promise) use(waiting.promise);
  return <textarea {...textProps(view)} aria-label="bio" />;
}

function LatePage() {
  const made = useForm(contact);
  return (
    <>
      <made.Field name="bio">{(bio) => <Suspense fallback="Wait"><Area view={bio} /></Suspense>}</made.Field>
      <button type="button" onClick={() => onForm(made)}>form</button>
    </>
  );
}

describe("hydration", () => {
  it("has no mismatch and keeps text typed before", async () => {
    const hydrate = serve(<StrictMode><Contact /></StrictMode>);
    const served = input("name");
    served.value = "Ada!";
    input("bio").value = "Math!";
    const unmount = await hydrate();
    expose();
    expect(form().get().values).toEqual({ name: "Ada!", bio: "Math!", agree: false });
    expect([input("name"), served.value]).toEqual([served, "Ada!"]);
    unmount();
  });

  it("keeps what somebody typed while a boundary inside the field waited", async () => {
    const hydrate = serve(<LatePage />);
    let release: (() => void) | undefined;
    waiting.promise = new Promise((resolve) => {
      release = resolve;
    });
    const unmount = await hydrate();
    input("bio").value = "Math!";
    await act(async () => release?.());
    expose();
    expect([form().get().values.bio, input("bio").value]).toEqual(["Math!", "Math!"]);
    waiting.promise = undefined;
    unmount();
  });
});
