// One contract, run against the full entry and /mini. A form written for
// /mini moves to the full entry by changing its import, so every behaviour
// mini has must match full's. Each case runs on full, full with the
// `perField()` no-op, mini, and mini with `perField()`, on every Solid the
// suite runs on.
import { createSignal } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import * as full from "../index.js";
import * as mini from "../mini.js";
import * as fullParts from "../plugins.js";
import { get, mount, settle, typeText } from "./dom.js";
import { flush } from "./solid.js";

/** The members of an entry the contract uses, typed as mini's. Full's fit them at runtime. */
interface Entry {
  readonly createForms: typeof mini.createForms;
  readonly createForm: typeof mini.createForm;
  readonly inputProps: typeof mini.inputProps;
  readonly fieldValidators: typeof mini.fieldValidators;
  readonly transform: typeof mini.transform;
  readonly text: typeof mini.text;
  readonly observe: typeof mini.observe;
}

// Full's types are wider than mini's, and the contract checks the runtime only.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const fullEntry = { ...full, ...fullParts } as unknown as Entry;
const miniEntry: Entry = mini;

const entries: readonly (readonly [name: string, entry: Entry, options: mini.FormsOptions])[] = [
  ["full", fullEntry, {}],
  ["full + perField()", fullEntry, { subscribe: mini.perField() }],
  ["mini", miniEntry, {}],
  ["mini + perField()", miniEntry, { subscribe: mini.perField() }],
];

interface Search {
  q: string;
  page: string;
}

type SearchForm = mini.SolidForm<Search>;
type SearchDefinition = mini.SolidFormDefinition<Search>;

const required = (value: string) => (value.trim() ? undefined : { message: "Type something." });
const digits = (value: string) => (/^\d+$/.test(value) ? undefined : { message: "A number." });

/** A schema with one cross-field issue: a page past the first needs a query. */
const paged: mini.StandardSchemaV1<Search> = {
  "~standard": {
    version: 1,
    vendor: "contract",
    validate: (value) => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const { q, page } = value as Search;
      return q || page === "1" ? { value: { q, page } } : { issues: [{ message: "Pick a query first.", path: ["page"] }] };
    },
  },
};

/** Holds the form the last mount made, for commands and reads from the test. */
const holder: { form?: SearchForm; host?: HTMLElement } = {};
const current = (): SearchForm => {
  if (holder.form === undefined) throw new Error("no form mounted");
  return holder.form;
};
const host = (): HTMLElement => {
  if (holder.host === undefined) throw new Error("no form mounted");
  return holder.host;
};

interface TextInputProps {
  readonly entry: Entry;
  readonly field: mini.FieldApi<string>;
  readonly label: string;
}

function TextInput(props: TextInputProps) {
  return (
    <>
      <input aria-label={props.label} {...props.entry.inputProps(props.field)} />
      <span role="status" aria-label={`${props.label} errors`}>
        {props.field.shownErrors.map((error) => error.message).join(",")}
      </span>
    </>
  );
}

const input = (label: string): HTMLInputElement => get(host(), `[aria-label="${label}"]`);
const errorsOf = (label: string): string => host().querySelector(`[aria-label="${label} errors"]`)?.textContent ?? "";
const statusText = (): string => host().querySelector("output")?.textContent ?? "";

/** Types into the input labelled `label` and applies the update. */
function type(label: string, value: string): void {
  typeText(input(label), value);
  flush();
}

/** Blurs the input labelled `label` and applies the update. */
function blur(label: string): void {
  input(label).dispatchEvent(new FocusEvent("blur"));
  flush();
}

/** Runs a command on the store and applies the update. */
function act(command: () => void): void {
  command();
  flush();
}

/** Submits and applies the update once the submit ends. */
async function submitted(): Promise<unknown> {
  const submission = await current().submit();
  flush();
  return submission;
}

const handleOf = (name: string): mini.NamedAnyFieldHandle => {
  const { store } = current();
  const handle = store.fieldAt(store.pathOf(name) ?? []);
  if (handle === undefined) throw new Error(`no field ${name}`);
  return handle;
};

/** Mounts a form with two text fields that show their errors, and the submit status, on one entry. */
function mountSearch(entry: Entry, definition: SearchDefinition, id?: string): void {
  const { host: element } = mount(() => {
    const form = id === undefined ? entry.createForm(definition) : entry.createForm(definition, { id });
    holder.form = form;
    return (
      <form.Form>
        {(formProps) => (
          <form {...formProps}>
            <form.Field name="q">{(field) => <TextInput entry={entry} field={field} label="Query" />}</form.Field>
            <form.Field name="page">{(field) => <TextInput entry={entry} field={field} label="Page" />}</form.Field>
            <output>{form.state.submission.status}</output>
            <button type="submit">Search</button>
          </form>
        )}
      </form.Form>
    );
  });
  holder.host = element;
}

describe.each(entries)("%s", (_name, entry, options) => {
  const forms = entry.createForms(options);
  const plain = (onSubmit?: (value: Search) => unknown) =>
    forms.define({
      defaultValues: { q: "", page: "1" },
      validate: { fields: entry.fieldValidators<Search>({ q: required }) },
      ...(onSubmit ? { onSubmit } : {}),
    });

  it("starts with empty errors and an idle form", () => {
    mountSearch(entry, plain());
    const { store, state } = current();
    expect(handleOf("q").peek()).toMatchObject({ value: "", name: "q", errors: [], shownErrors: [], invalid: false, touched: false });
    expect(store.getFormSnapshot()).toMatchObject({ submitting: false, submission: { status: "idle" }, submitCount: 0 });
    expect(state).toMatchObject({ valid: true, submitting: false, submission: { status: "idle" }, submitCount: 0 });
    expect(input("Query").value).toBe("");
    expect(input("Page").value).toBe("1");
    expect(statusText()).toBe("idle");
  });

  it("keeps snapshot identity until a member changes", () => {
    mountSearch(entry, plain());
    const { store } = current();
    const page = handleOf("page").peek();
    const form = store.getFormSnapshot();
    act(() => handleOf("page").setValue("1"));
    expect(handleOf("page").peek()).toBe(page);
    act(() => handleOf("q").setValue("shoes"));
    expect(handleOf("page").peek()).toBe(page);
    expect(store.getFormSnapshot()).toBe(form);
    expect(handleOf("q").peek().value).toBe("shoes");
    expect(input("Query").value).toBe("shoes");
  });

  it("shows a validator's error after blur and rechecks it on input", () => {
    mountSearch(entry, plain());
    expect(errorsOf("Query")).toBe("");
    blur("Query");
    expect(errorsOf("Query")).toBe("Type something.");
    expect(input("Query").getAttribute("aria-invalid")).toBe("true");
    expect(handleOf("q").peek().touched).toBe(true);
    type("Query", "shoes");
    expect(errorsOf("Query")).toBe("");
    expect(input("Query").hasAttribute("aria-invalid")).toBe(false);
    type("Query", " ");
    expect(errorsOf("Query")).toBe("Type something.");
    expect(current().store.getFormSnapshot().valid).toBe(false);
    expect(current().state.valid).toBe(false);
  });

  it("shows every field's errors after a failed submit", async () => {
    const onSubmit = vi.fn<(value: Search) => void>();
    mountSearch(entry, plain(onSubmit));
    await submitted();
    expect(errorsOf("Query")).toBe("Type something.");
    expect(statusText()).toBe("invalid");
    expect(current().state.submitCount).toBe(1);
    expect(onSubmit).not.toHaveBeenCalled();
    type("Query", "shoes");
    expect(errorsOf("Query")).toBe("");
  });

  it("puts a Standard Schema's issues on the fields they name", async () => {
    const schema: mini.StandardSchemaV1<Search> = {
      "~standard": {
        version: 1,
        vendor: "contract",
        validate: (value) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const { q, page } = value as Search;
          const issues = [
            ...(q ? [] : [{ message: "Required.", path: ["q"] }]),
            ...(/^\d+$/.test(page) ? [] : [{ message: "A number.", path: [{ key: "page" }] }]),
          ];
          return issues.length ? { issues } : { value: { q, page } };
        },
      },
    };
    const onSubmit = vi.fn<(value: Search) => void>();
    mountSearch(entry, forms.define({ schema, defaultValues: { q: "", page: "x" }, onSubmit }));
    await submitted();
    expect(errorsOf("Query")).toBe("Required.");
    expect(errorsOf("Page")).toBe("A number.");
    type("Query", "shoes");
    type("Page", "2");
    expect(errorsOf("Query")).toBe("");
    expect(errorsOf("Page")).toBe("");
    await submitted();
    expect(onSubmit).toHaveBeenCalledWith({ q: "shoes", page: "2" }, expect.anything());
  });

  it("rechecks a schema's cross-field issue on a touched field when another field changes", () => {
    mountSearch(entry, forms.define({ schema: paged, defaultValues: { q: "shoes", page: "1" } }));
    const { store } = current();
    blur("Query");
    type("Page", "2");
    blur("Page");
    expect(errorsOf("Page")).toBe("");
    type("Query", "");
    expect(errorsOf("Page")).toBe("Pick a query first.");
    expect(store.getFormSnapshot().valid).toBe(false);
    type("Query", "hats");
    expect(errorsOf("Page")).toBe("");
    expect(handleOf("page").peek()).toMatchObject({ errors: [], invalid: false });
    expect(store.getFormSnapshot().valid).toBe(true);
  });

  it("keeps other fields' validator errors when the schema runs for one field", async () => {
    mountSearch(
      entry,
      forms.define({ schema: paged, defaultValues: { q: "", page: "1" }, validate: { fields: entry.fieldValidators<Search>({ q: required, page: digits }) } }),
    );
    const { store } = current();
    blur("Query");
    blur("Page");
    expect(errorsOf("Query")).toBe("Type something.");
    type("Page", "2");
    expect(errorsOf("Page")).toBe("Pick a query first.");
    expect(errorsOf("Query")).toBe("Type something.");
    type("Query", "shoes");
    expect(errorsOf("Query")).toBe("");
    expect(errorsOf("Page")).toBe("");
    expect(store.getFormSnapshot().valid).toBe(true);
    act(() => store.reset());
    await submitted();
    type("Page", "3");
    expect(errorsOf("Query")).toBe("Type something.");
    expect(handleOf("q").peek()).toMatchObject({ errors: [{ message: "Type something." }], invalid: true });
    expect(errorsOf("Page")).toBe("Pick a query first.");
    // The schema's issues come before a field validator's errors.
    type("Page", "x");
    expect(errorsOf("Page")).toBe("Pick a query first.,A number.");
  });

  it("runs one submit at a time and ends succeeded or failed", async () => {
    const pending: ((result: string) => void)[] = [];
    const onSubmit = vi.fn<(value: Search) => Promise<string>>(() => new Promise<string>((resolve) => pending.push(resolve)));
    mountSearch(entry, plain(onSubmit));
    type("Query", "shoes");
    const first = current().submit();
    const second = current().submit();
    // Full validates before it calls onSubmit, a tick later.
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    await settle();
    expect(onSubmit).toHaveBeenCalledWith({ q: "shoes", page: "1" }, expect.anything());
    expect(statusText()).toBe("submitting");
    expect(current().state.submitting).toBe(true);
    pending[0]?.("done");
    await first;
    flush();
    expect(statusText()).toBe("succeeded");
    // Full hands the second caller its own promise of the same submission.
    expect(await second).toEqual(await first);
    expect(current().store.getFormSnapshot().submission).toEqual({ status: "succeeded", result: "done" });

    onSubmit.mockImplementationOnce(() => Promise.reject(new Error("offline")));
    await submitted();
    expect(statusText()).toBe("failed");
    expect(current().store.getFormSnapshot().submitCount).toBe(2);
  });

  it("submits from the form element, with the browser's validation off", async () => {
    const onSubmit = vi.fn<(value: Search) => void>();
    mountSearch(entry, plain(onSubmit));
    type("Query", "shoes");
    const element = host().querySelector("form");
    expect(element?.noValidate).toBe(true);
    element?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("shows setErrors at once and clears a field's on its next edit", () => {
    mountSearch(entry, plain());
    act(() => current().store.setErrors({ fields: { q: { message: "Taken." }, page: { message: "Too far." } } }));
    expect(errorsOf("Query")).toBe("Taken.");
    expect(errorsOf("Page")).toBe("Too far.");
    type("Query", "boots");
    expect(errorsOf("Query")).toBe("");
    expect(errorsOf("Page")).toBe("Too far.");
  });

  it("names ids after the form and resets everything but the submit count", async () => {
    mountSearch(entry, plain(), "search");
    expect(current().id).toBe("search");
    expect(host().querySelector("form")?.id).toBe("search");
    expect(input("Query").id).toBe("search--q");
    expect(handleOf("q").id).toBe("search--q");
    type("Query", "x");
    blur("Query");
    await submitted();
    act(() => current().store.reset());
    expect(input("Query").value).toBe("");
    expect(errorsOf("Query")).toBe("");
    expect(handleOf("q").peek()).toMatchObject({ touched: false, errors: [] });
    // The count is of every submit the store ran, so a reset keeps it.
    expect(current().store.getFormSnapshot()).toMatchObject({ submission: { status: "idle" }, submitCount: 1 });
    blur("Query");
    expect(errorsOf("Query")).toBe("Type something.");
    expect(input("Query").getAttribute("aria-describedby")).toBe("search--q---error");
  });

  it("takes new values on reset, and a later reset comes back to them", () => {
    mountSearch(entry, plain());
    type("Query", "x");
    blur("Query");
    act(() => current().store.setErrors({ fields: { page: { message: "Too far." } } }));
    act(() => current().store.reset({ values: { q: "saved", page: "3" } }));
    expect(input("Query").value).toBe("saved");
    expect(input("Page").value).toBe("3");
    expect(errorsOf("Page")).toBe("");
    expect(handleOf("q").peek()).toMatchObject({ value: "saved", touched: false, errors: [] });
    type("Query", "edited");
    act(() => current().store.reset());
    expect(input("Query").value).toBe("saved");
  });

  it("gives every form its own generated id", () => {
    mountSearch(entry, plain());
    const one = input("Query").id;
    mountSearch(entry, plain());
    const two = input("Query").id;
    expect(one).toMatch(/--q$/);
    expect(one).not.toBe(two);
  });

  it("runs the portable parts where they are pinned", () => {
    const seen: string[] = [];
    const Query = forms.fieldset<string>(
      entry.transform((value) => value.trimStart()),
      entry.text((value) => value.toUpperCase()),
      entry.observe((value) => {
        seen.push(value);
      }),
    );
    mountSearch(entry, forms.define({ defaultValues: { q: "  hats", page: "1" } }, Query.at("q")));
    expect(handleOf("q").peek().value).toBe("hats");
    expect(input("Query").value).toBe("HATS");
    type("Query", "  caps");
    expect(handleOf("q").peek().value).toBe("caps");
    expect(input("Query").value).toBe("CAPS");
    expect(seen[seen.length - 1]).toBe("caps");
    act(() => handleOf("page").setValue("2"));
    expect(seen.filter((value) => value === "caps")).toHaveLength(1);
  });

  it("lets a text part place the caret after an edit", () => {
    const calls: [string, string][] = [];
    const Query = forms.fieldset<string>(
      entry.text(
        (value) => value.toUpperCase(),
        (control, value) => {
          calls.push([control.value, value]);
          control.value = value.toUpperCase();
          control.setSelectionRange(1, 1);
        },
      ),
    );
    mountSearch(entry, forms.define({ defaultValues: { q: "", page: "1" } }, Query.at("q")));
    type("Query", "ab");
    expect(calls).toEqual([["ab", "ab"]]);
    expect(input("Query").value).toBe("AB");
    expect(input("Query").selectionStart).toBe(1);
  });

  it("refuses a write when a transform returns refuse", () => {
    const digitsOnly = forms.fieldset<string>(entry.transform((value) => (/^\d*$/.test(value) ? value : mini.refuse)));
    mountSearch(entry, forms.define({ defaultValues: { q: "", page: "1" } }, digitsOnly.at("page")));
    type("Page", "2x");
    expect(handleOf("page").peek().value).toBe("1");
    type("Page", "22");
    expect(handleOf("page").peek().value).toBe("22");
  });

  it("renders plain children of form.Form as they are", () => {
    const { host: element } = mount(() => {
      const form = entry.createForm(plain());
      return (
        <form.Form>
          <p>plain</p>
        </form.Form>
      );
    });
    expect(element.innerHTML).toBe("<p>plain</p>");
  });

  it("reads form.state and a field outside any owner without subscribing", () => {
    const form = entry.createForm(plain(), { id: "free" });
    expect(form.state.submission.status).toBe("idle");
    let field: mini.ExactFieldApi<string> | undefined;
    form.Field({
      name: "q",
      children: (given) => {
        field = given;
        return null;
      },
    });
    form.store.fieldAt(["q"])?.setValue("shoes");
    expect(field?.value).toBe("shoes");
    expect(field?.text).toBe("shoes");
  });
});

interface SearchOptions {
  readonly q: string;
  readonly onSaved: (value: Search) => void;
}

type OptionsDefinition = mini.SolidFormDefinition<Search, mini.FormError, undefined, unknown, SearchOptions>;

/** Mounts a form whose definition takes options, with one text field, on one entry. */
function mountOptions(entry: Entry, definition: OptionsDefinition, options: SearchOptions, id?: string): void {
  const { host: element } = mount(() => {
    const form = entry.createForm(definition, options, id === undefined ? undefined : { id });
    holder.form = form;
    return <form.Field name="q">{(field) => <TextInput entry={entry} field={field} label="Query" />}</form.Field>;
  });
  holder.host = element;
}

describe.each(entries)("%s: define((options) => config)", (_name, entry, options) => {
  const forms = entry.createForms(options);
  /** A definition from options, and a mock that records each call of its function. */
  const defined = () => {
    const made = vi.fn<(given: SearchOptions) => void>();
    const definition = forms.define((given: SearchOptions) => {
      made(given);
      return { defaultValues: { q: given.q, page: "1" }, onSubmit: (value: Search) => given.onSaved(value) };
    });
    return { definition, made };
  };

  it("starts from the options and submits through them", async () => {
    const onSaved = vi.fn<(value: Search) => void>();
    const { definition, made } = defined();
    mountOptions(entry, definition, { q: "hats", onSaved });
    expect(made).toHaveBeenCalledTimes(1);
    expect(input("Query").value).toBe("hats");
    await submitted();
    expect(onSaved).toHaveBeenCalledWith({ q: "hats", page: "1" });
  });

  it("takes per-form settings after the options", () => {
    mountOptions(entry, defined().definition, { q: "hats", onSaved: () => {} }, "search");
    expect(current().id).toBe("search");
    expect(input("Query").id).toBe("search--q");
    expect(input("Query").value).toBe("hats");
  });

  it("runs the function once per createStore, with that store's options", () => {
    const { definition, made } = defined();
    const one = definition.createStore({ q: "a", onSaved: () => {} }, { id: "one" });
    const two = definition.createStore({ q: "b", onSaved: () => {} });
    expect(made).toHaveBeenCalledTimes(2);
    expect(one.id).toBe("one");
    expect(two.id).toBe("form");
    expect(one.fieldAt(["q"])?.peek().value).toBe("a");
    expect(two.fieldAt(["q"])?.peek().value).toBe("b");
  });
});

describe.each(entries)("%s: a refused submit", (_name, entry, options) => {
  const forms = entry.createForms(options);
  const define = (onSubmit: (value: Search, ctx: mini.SubmitContext<Search>) => unknown) =>
    forms.define({ defaultValues: { q: "shoes", page: "1" }, validate: { fields: entry.fieldValidators<Search>({ q: required }) }, onSubmit });

  it.each([
    ["returns nothing", undefined],
    ["returns a value", "saved"],
  ])("ends invalid when onSubmit calls store.setErrors and %s", async (_case, result) => {
    mountSearch(
      entry,
      define((_value, { store }) => {
        store.setErrors({ fields: { q: { message: "Taken." } } });
        return result;
      }),
    );
    expect(await submitted()).toEqual({ status: "invalid" });
    expect(statusText()).toBe("invalid");
    expect(errorsOf("Query")).toBe("Taken.");
  });

  it("ends invalid when onSubmit sets a field's errors", async () => {
    mountSearch(
      entry,
      define((_value, { store }) => {
        store.fieldAt(store.pathOf("page") ?? [])?.setErrors({ message: "Too far." });
      }),
    );
    expect(await submitted()).toEqual({ status: "invalid" });
    expect(errorsOf("Page")).toBe("Too far.");
  });

  it("ends succeeded when onSubmit returns nothing and sets no errors", async () => {
    mountSearch(
      entry,
      define(() => {}),
    );
    expect(await submitted()).toEqual({ status: "succeeded", result: undefined });
  });

  it("ends succeeded when an edit made while onSubmit runs fails a validator", async () => {
    const pending: (() => void)[] = [];
    mountSearch(
      entry,
      define(() => new Promise<void>((resolve) => pending.push(resolve))),
    );
    const running = current().submit();
    // The full entry awaits validation before it calls onSubmit, and an error then would block the submit.
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    type("Query", " ");
    expect(errorsOf("Query")).toBe("Type something.");
    pending[0]?.();
    await running;
    expect(current().store.getFormSnapshot().submission).toEqual({ status: "succeeded", result: undefined });
  });
});

interface TextFieldProps {
  readonly field: mini.FieldApi<string>;
  readonly label: string;
  readonly hint?: string;
}

/** The props each `TextField` got, in order. */
const received: TextFieldProps[] = [];

/** A registered field component, bound by hand so it needs neither entry's `inputProps`. */
function TextField(props: TextFieldProps) {
  received.push(props);
  return (
    <>
      <input
        aria-label={props.label}
        id={props.field.id}
        value={props.field.text}
        onInput={(event) => props.field.setText(event.currentTarget.value, event)}
        onBlur={() => props.field.handleBlur()}
      />
      <span role="status" aria-label={`${props.label} errors`}>
        {props.field.shownErrors.map((error) => error.message).join(",")}
      </span>
      {props.hint === undefined ? null : <small>{props.hint}</small>}
    </>
  );
}

describe.each(entries)("%s: registered field components", (_name, entry, options) => {
  const forms = entry.createForms({ ...options, fields: { TextField } });
  const definition = forms.define({
    defaultValues: { q: "", page: "1" },
    validate: { fields: entry.fieldValidators<Search>({ q: required }) },
  });
  type Registered = mini.FormOf<typeof definition>;
  const seen: { form?: Registered } = {};

  /** Mounts the form, with the page field's label from a signal. */
  function mountRegistered(): (label: string) => void {
    const [label, setLabel] = createSignal("Page");
    const { host: element } = mount(() => {
      const form = entry.createForm(definition);
      seen.form = form;
      return (
        <form {...form.formProps}>
          <form.TextField name="q" label="Query" hint="Brand or model" />
          <form.TextField name="page" label={label()} />
        </form>
      );
    });
    holder.host = element;
    return (next) => {
      setLabel(next);
      flush();
    };
  }

  it("renders the component with its own props and the named field", () => {
    received.length = 0;
    mountRegistered();
    expect(input("Query").value).toBe("");
    expect(input("Page").value).toBe("1");
    expect(host().querySelector("small")?.textContent).toBe("Brand or model");
    expect(received[0]?.label).toBe("Query");
    expect(received[0]?.field.name).toBe("q");
    // `name` is the bound component's own and never reaches the registered one.
    expect(received.every((props) => !("name" in props))).toBe(true);
    type("Page", "2");
    const store = seen.form?.store;
    expect(store?.fieldAt(store.pathOf("page") ?? [])?.peek().value).toBe("2");
    expect(input("Page").value).toBe("2");
  });

  it("keeps the component's own props reactive", () => {
    const setLabel = mountRegistered();
    const page = input("Page");
    setLabel("Pages");
    expect(input("Pages")).toBe(page);
    expect(errorsOf("Pages")).toBe("");
  });

  it("shows the field's errors after blur", () => {
    mountRegistered();
    blur("Query");
    expect(errorsOf("Query")).toBe("Type something.");
    type("Query", "shoes");
    expect(errorsOf("Query")).toBe("");
  });

  it("keeps each bound component's identity for the life of the form", () => {
    mountRegistered();
    const first = seen.form?.TextField;
    type("Query", "shoes");
    expect(seen.form?.TextField).toBe(first);
  });

  it("keeps the form's own members over a registered component of the same name", async () => {
    const clashing = entry
      .createForms({
        ...options,
        // @ts-expect-error: submit is the form's own
        fields: { submit: TextField },
      })
      .define({ defaultValues: { q: "", page: "1" } });
    mount(() => {
      holder.form = entry.createForm(clashing);
      return null;
    });
    // A bound component would need a name and throw.
    await submitted();
    expect(current().store.getFormSnapshot().submitCount).toBe(1);
  });
});

describe("perField()", () => {
  // The full entry always wakes per field. Mini wakes every listener on each change unless the form opts in.
  it.each([
    ["full", 0, fullEntry, {}],
    ["mini", 1, miniEntry, {}],
    ["mini + perField()", 0, miniEntry, { subscribe: mini.perField() }],
  ] as const)("%s: a write that leaves the form snapshot alone wakes the form listener %i times", (_name, wakes, entry, options: mini.FormsOptions) => {
    const definition = entry.createForms(options).define({ defaultValues: { q: "", page: "1" } });
    mountSearch(entry, definition);
    const listener = vi.fn<() => void>();
    const stop = current().store.subscribeForm(listener);
    act(() => handleOf("q").setValue("shoes"));
    stop();
    expect(listener).toHaveBeenCalledTimes(wakes);
  });
});
