import { fireEvent } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  define,
  each,
  field,
  fieldTiming,
  type HeadlessForm,
  type KeyedRows,
  pipe,
  type Row,
  type StateHandle,
  useFieldPending,
  useFieldState,
  useForm,
  useRows,
  useTextRef,
  validateAsync,
  withFields,
  withRows,
  withTimedValidation,
} from "../src/index.js";
import { type Commits, settle, useCommits } from "../src/__tests__/helpers.js";
import { act, render } from "./render.js";

const commits: Commits = new Map();
beforeEach(() => commits.clear());

interface Tag {
  id: string;
  title: string;
}
interface Values {
  name: string;
  email: string;
  agree: boolean;
  tags: Tag[];
}
const profile = pipe(define, withFields, withRows)({
  fields: {
    name: field(""),
    email: field(""),
    agree: field(false),
    tags: each({ id: field(""), title: field("") }, { keyOf: ({ id }) => id }),
  },
  defaultValues: { tags: [{ id: "a", title: "a" }, { id: "b", title: "b" }] },
});

interface TextProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

function Text({ handle, label }: TextProps) {
  useCommits(commits, label);
  const { value } = useFieldState(handle);
  return <input ref={useTextRef(handle)} aria-label={label} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
}

function Agree({ handle }: { readonly handle: StateHandle<boolean> }) {
  const { value } = useFieldState(handle);
  return <input type="checkbox" aria-label="Agree" checked={value} onChange={(event) => handle.setValue(event.target.checked)} />;
}

function TagInput({ tags, row, index }: { readonly tags: KeyedRows<Tag>; readonly row: Row; readonly index: number }) {
  const title = tags.field(row, "title");
  const { value } = useFieldState(title);
  return <input aria-label={`Tag ${index}`} value={value} onChange={(event) => title.setValue(event.target.value)} />;
}

function Tags({ tags }: { readonly tags: KeyedRows<Tag> }) {
  useCommits(commits, "tags");
  return (
    <>
      {useRows(tags).map((row, index) => (
        <TagInput key={row.id} tags={tags} row={row} index={index} />
      ))}
    </>
  );
}

const holder: { form?: HeadlessForm<Values, undefined> & { rows(key: "tags"): KeyedRows<Tag> } } = {};
const current = () => {
  if (holder.form === undefined) throw new Error("no form rendered");
  return holder.form;
};

function Profile() {
  const form = useForm(profile);
  useEffect(() => {
    holder.form = form;
  });
  return (
    <>
      <Text handle={form.field("name")} label="Name" />
      <Text handle={form.field("email")} label="Email" />
      <Agree handle={form.field("agree")} />
      <Tags tags={form.rows("tags")} />
    </>
  );
}

const input = (container: HTMLElement, label: string): HTMLInputElement => {
  const found = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
};

describe("fields", () => {
  it("re-renders a field on its own change and not on another field's", async () => {
    const { container } = await render(<Profile />);
    commits.clear();
    await act(() => fireEvent.change(input(container, "Email"), { target: { value: "ada@example.com" } }));
    expect(input(container, "Email").value).toBe("ada@example.com");
    expect(Object.fromEntries(commits)).toEqual({ Email: 1 });
  });

  it("binds text and checkbox inputs", async () => {
    const { container } = await render(<Profile />);
    const form = current();
    await act(() => fireEvent.change(input(container, "Name"), { target: { value: "Ada" } }));
    expect(form.field("name").get().value).toBe("Ada");
    await act(() => form.field("name").setValue("Grace"));
    expect(input(container, "Name").value).toBe("Grace");
    await act(() => fireEvent.click(input(container, "Agree")));
    expect(form.field("agree").get().value).toBe(true);
    await act(() => form.field("agree").setValue(false));
    expect(input(container, "Agree").checked).toBe(false);
  });
});

describe("rows", () => {
  it("adds and removes rows, and keeps each row's element by key", async () => {
    const { container } = await render(<Profile />);
    const tags = current().rows("tags");
    const second = input(container, "Tag 1");
    commits.clear();
    await act(() => fireEvent.change(second, { target: { value: "b2" } }));
    expect(commits.has("tags")).toBe(false);

    const [first] = tags.get().rows;
    if (first === undefined) throw new Error("no rows");
    await act(() => tags.remove(first));
    expect(input(container, "Tag 0")).toBe(second);
    expect(second.value).toBe("b2");

    await act(() => tags.insert(1, { id: "c", title: "c" }));
    expect(input(container, "Tag 0")).toBe(second);
    expect(input(container, "Tag 1").value).toBe("c");
    expect(current().get().values.tags).toEqual([{ id: "b", title: "b2" }, { id: "c", title: "c" }]);
  });
});

describe("timed checks", () => {
  it("shows a pending check, then its error", async () => {
    const answers: ((message: string) => void)[] = [];
    const contact = pipe(define, withFields, withTimedValidation(fieldTiming()))({
      fields: {
        name: field(
          "",
          validateAsync(() => new Promise<{ message: string }>((resolve) => { answers.push((message) => resolve({ message })); })),
        ),
      },
    });
    function Contact() {
      const name = useForm(contact).field("name");
      const { value, errors } = useFieldState(name);
      const pending = useFieldPending(name);
      return (
        <>
          <input aria-label="Name" value={value} onChange={(event) => name.setValue(event.target.value)} onBlur={name.handleBlur} />
          <p>{pending ? "checking" : errors.map(({ message }) => message).join()}</p>
        </>
      );
    }
    const answer = (message: string) =>
      act(async () => {
        answers[answers.length - 1]?.(message);
        await settle();
      });
    const { container } = await render(<Contact />);
    const shown = () => container.querySelector("p")?.textContent;
    const name = input(container, "Name");
    await act(() => name.focus());
    await act(() => name.blur());
    expect(shown()).toBe("checking");
    await answer("Missing");
    expect(shown()).toBe("Missing");
    await act(() => fireEvent.change(name, { target: { value: "Ada" } }));
    expect(shown()).toBe("checking");
    await answer("Taken");
    expect(shown()).toBe("Taken");
  });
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

const note = define({ defaultValues: { text: "" } });
const liveNote: { count?: { readonly count: number } } = {};

function Note() {
  const form = useForm(note);
  const [{ live, handle }] = useState(() => counted(form.field("text")));
  useEffect(() => {
    liveNote.count = live;
  });
  return <Text handle={handle} label="Text" />;
}

describe("unmount", () => {
  it("removes every subscription", async () => {
    const { unmount } = await render(<Note />);
    expect(liveNote.count?.count).toBe(1);
    await unmount();
    expect(liveNote.count?.count).toBe(0);
  });
});
