import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useMemo } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { define, field, type HeadlessForm, pipe, useFieldState, useForm, validate, withFeature, withFields, withValidation } from "../index.js";
import { type Commits, settle, useCommits } from "./helpers.js";
import { refresh } from "./refresh.js";

// Fast Refresh runs an edited module again and keeps the state of its mounted
// components. These tests do the same: `load` stands for the module body, and
// assigning `signUp` stands for the reload. The page is never remounted.

interface Value {
  readonly name: string;
}

/** The module body. Its form takes a name of at least `min` characters. */
const load = (min: number, onSubmit: (value: Value) => void) =>
  pipe(define, withFields, withValidation)({
    fields: { name: field("", validate((name: string) => (name.length < min ? { message: `at least ${min}` } : undefined))) },
    onSubmit: (value) => onSubmit(value),
  });

const first = vi.fn<(value: Value) => void>();
const second = vi.fn<(value: Value) => void>();
let signUp = load(1, first);

const commits: Commits = new Map();
const seen: { form?: HeadlessForm<{ name: string }, void> } = {};

beforeEach(() => {
  signUp = load(1, first);
  first.mockClear();
  second.mockClear();
  commits.clear();
});

function Page(props: { readonly render: number }) {
  const form = useForm(signUp);
  const name = form.field("name");
  const { value, errors } = useFieldState(name);
  useCommits(commits, "page");
  useEffect(() => {
    seen.form = form;
  });
  return (
    <form
      data-render={props.render}
      onSubmit={(event) => {
        event.preventDefault();
        void form.submit();
      }}
    >
      <input value={value} onChange={(event) => name.setValue(event.target.value)} />
      <output>{errors.map(({ message }) => message).join()}</output>
      <button type="submit">Save</button>
    </form>
  );
}

const input = () => screen.getByRole<HTMLInputElement>("textbox");
async function save(text: string) {
  fireEvent.change(input(), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await act(settle);
}

it("keeps the same form and adds no commits while the definition stays the same", () => {
  const { rerender } = render(<Page render={1} />);
  const { form } = seen;
  commits.clear();
  rerender(<Page render={2} />);
  rerender(<Page render={3} />);
  expect(seen.form).toBe(form);
  expect(Object.fromEntries(commits)).toEqual({ page: 2 });
});

it("makes a form from a new definition in one commit, with its checks and onSubmit", async () => {
  const { rerender } = render(<Page render={1} />);
  const { form: old } = seen;
  const element = input();
  signUp = load(3, second);
  commits.clear();
  rerender(<Page render={2} />);
  expect(Object.fromEntries(commits)).toEqual({ page: 1 });
  expect(seen.form).not.toBe(old);
  expect(input()).toBe(element);

  // "ab" passes the old check and fails the new one.
  await save("ab");
  expect(screen.getByRole("status").textContent).toBe("at least 3");
  await save("abc");
  expect(second.mock.calls).toEqual([[{ name: "abc" }]]);
  expect(first).not.toHaveBeenCalled();
});

it("stops re-rendering for writes to the old form", () => {
  const { rerender } = render(<Page render={1} />);
  const { form: old } = seen;
  signUp = load(3, second);
  rerender(<Page render={2} />);
  commits.clear();
  act(() => old?.field("name").setValue("stale"));
  expect(Object.fromEntries(commits)).toEqual({});
  expect(input().value).toBe("");
});

function Inline({ render: count }: { readonly render: number }) {
  // The Compiler would memoize the definition.
  "use no memo";
  const form = useForm(define({ defaultValues: { name: "first" } }));
  const name = form.field("name");
  const { value } = useFieldState(name);
  useCommits(commits, "page");
  return <input data-render={count} value={value} onChange={(event) => name.setValue(event.target.value)} />;
}

function Memoized({ name }: { readonly name: string }) {
  const form = useForm(useMemo(() => define({ defaultValues: { name } }), [name]));
  return <p>{useFieldState(form.field("name")).value}</p>;
}

describe("a definition made in a render", () => {
  it("keeps the first form and its edits, and warns once", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    // Without StrictMode, whose extra render already finds out on the first one.
    const { rerender } = render(<Inline render={1} />, { reactStrictMode: false });
    fireEvent.change(input(), { target: { value: "Ada" } });
    commits.clear();
    rerender(<Inline render={2} />);
    rerender(<Inline render={3} />);
    expect([input().value, commits.get("page")]).toEqual(["Ada", 2]);
    expect(error.mock.calls).toEqual([[expect.stringMatching(/useForm got a new definition on every render.*#react:form:unstable$/)]]);
    error.mockRestore();
  });

  it("still makes a new form for a memoized one, each time it changes", () => {
    const { container, rerender } = render(<Memoized name="Ada" />);
    for (const name of ["Grace", "Joan", "Ada"]) {
      rerender(<Memoized name={name} />);
      expect(container.textContent).toBe(name);
    }
  });
});

describe.each([true, false])("a Fast Refresh of the component, StrictMode %s", (reactStrictMode) => {
  it("leaves the form connected, with its edits and its features running", async () => {
    const log: string[] = [];
    const saved = vi.fn<(values: { name: string }) => void>();
    const note = withFeature(define({ defaultValues: { name: "" }, onSubmit: (values) => saved(values) }), "live", (_form, onConnect) => {
      onConnect(() => {
        log.push("start");
        return () => void log.push("stop");
      });
      return true;
    });
    const useNote = () => useForm(note);
    const made: { form?: ReturnType<typeof useNote> } = {};
    // Two versions of one component, as the module before and after an edit has.
    function Before() {
      const form = useNote();
      useEffect(() => { made.form = form; }, [form]);
      return <p>before {useFieldState(form.field("name")).value}</p>;
    }
    function After() {
      const form = useNote();
      useEffect(() => { made.form = form; }, [form]);
      return <p>after {useFieldState(form.field("name")).value}</p>;
    }
    const { container, unmount } = render(<Before />, { reactStrictMode });
    const { form } = made;
    act(() => form?.field("name").setValue("Ada"));
    log.length = 0;

    act(() => refresh(Before, After));
    expect(container.textContent).toBe("after Ada");
    expect(made.form).toBe(form);
    // React renders twice under StrictMode, and the second render doesn't ask for the effects again.
    expect(log).toEqual(reactStrictMode ? [] : ["stop", "start"]);
    await act(async () => {
      expect(await form?.submit()).toMatchObject({ status: "succeeded" });
    });
    expect(saved.mock.calls).toEqual([[{ name: "Ada" }]]);

    unmount();
    expect(log.slice(-1)).toEqual(["stop"]);
    expect(await form?.submit()).toMatchObject({ status: "cancelled" });
  });
});
