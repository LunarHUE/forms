import { act, fireEvent, render, screen } from "@testing-library/react";
import { type FormEvent, memo, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createForms, define, fieldValidators, useFieldRef, useForm, useWebSubmit } from "./index.js";
import { settle } from "./test/helpers.js";

// `useWebSubmit` with React's own refs and events, all through the package's
// entry. Testing Library renders under StrictMode, which also detaches and
// attaches every ref again on mount.

interface SaveArguments {
  readonly action: "draft" | "publish";
  readonly notify?: boolean;
}

/** The title and the arguments of each submission that reached `onSubmit`. */
const saves: [title: string, intent: SaveArguments | undefined][] = [];
/** Whether each submit event was prevented by the time it reached the document. */
const prevented: boolean[] = [];
const record = (event: Event) => { prevented.push(event.defaultPrevented); };

beforeEach(() => {
  saves.length = 0;
  prevented.length = 0;
  document.addEventListener("submit", record);
});
afterEach(() => { document.removeEventListener("submit", record); });

const forms = createForms();
/** Its `submit` can go without arguments. */
const post = forms.define(({ title }: { readonly title: string }) => ({
  defaultValues: { title },
  onSubmit: (value, { intent }: { readonly intent: SaveArguments | undefined }) => { saves.push([value.title, intent]); },
}));
/** Its `submit` needs them. */
const strict = forms.define({
  defaultValues: { title: "Strict" },
  onSubmit: (value, { intent }: { readonly intent: SaveArguments }) => { saves.push([value.title, intent]); },
});

const usePost = (title: string) => useWebSubmit(useForm(post, { title }));

interface PostProps {
  readonly title: string;
  /** What the button submits with. Without it, the button gets no `submitProps`. */
  readonly args?: SaveArguments;
}

function Post({ title, args }: PostProps) {
  const { formProps, submitProps } = usePost(title);
  return (
    <form {...formProps}>
      <button {...(args ? submitProps(args) : {})}>{title}</button>
    </form>
  );
}

/** Two forms, where only the first one's button changes. */
function Pair({ args }: { readonly args: SaveArguments }) {
  return (
    <>
      <Post title="One" args={args} />
      <Post title="Two" args={{ action: "publish" }} />
    </>
  );
}

/** One button for two forms. `target` is the form it submits and `linked` the one whose props it has. */
function Shared({ target, linked }: { readonly target: "one" | "two"; readonly linked: "one" | "two" }) {
  const webs = { one: usePost("One"), two: usePost("Two") };
  return (
    <>
      <form id="one" {...webs.one.formProps} />
      <form id="two" {...webs.two.formProps} />
      <button form={target} {...webs[linked].submitProps({ action: "publish" })}>
        Save
      </button>
    </>
  );
}

function Strict({ fallback }: { readonly fallback: SaveArguments }) {
  const form = useForm(strict);
  const { formProps, submitProps } = useWebSubmit(form, { fallback });
  return (
    <form aria-label="strict" {...form.formProps} {...formProps}>
      <button {...submitProps({ action: "publish" })}>Publish</button>
      <button type="submit">Plain</button>
    </form>
  );
}

/** Two buttons with the props of one `submitProps` call. */
function Bars({ both }: { readonly both: boolean }) {
  const { formProps, submitProps } = usePost("One");
  const [publish] = useState(() => submitProps({ action: "publish" }));
  return (
    <form {...formProps}>
      {both && <button {...publish}>Top</button>}
      <button {...publish}>Bottom</button>
    </form>
  );
}

/** A form with another one in a portal inside it. */
function Page() {
  const { formProps, submitProps } = usePost("Page");
  return (
    <form {...formProps}>
      <button {...submitProps({ action: "publish" })}>Save page</button>
      {createPortal(<Post title="Dialog" args={{ action: "draft" }} />, document.body)}
    </form>
  );
}

/** Each result of `useWebSubmit` that `Buttons` got. */
const seen = new Set<object>();

const Buttons = memo(function Buttons({ web }: { readonly web: ReturnType<typeof usePost> }) {
  useEffect(() => { seen.add(web); }, [web]);
  return <button {...web.submitProps({ action: "publish" })}>Save</button>;
});

/** Changes the form given to `useWebSubmit`. */
function Switching({ second }: { readonly second: boolean }) {
  const [one, two] = [useForm(post, { title: "One" }), useForm(post, { title: "Two" })];
  const web = useWebSubmit(second ? two : one);
  return (
    <form {...web.formProps}>
      <Buttons web={web} />
    </form>
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

async function click(name: string) {
  fireEvent.click(button(name));
  await act(settle);
}

async function requestSubmit(form: HTMLFormElement | null, submitter?: HTMLElement) {
  act(() => { form?.requestSubmit(submitter); });
  await act(settle);
}

describe("submitProps in React", () => {
  it("submits once with the mounted button's arguments and writes none of them to the button", async () => {
    render(<Post title="One" args={{ action: "publish" }} />);
    expect(button("One").outerHTML).toBe('<button type="submit">One</button>');
    await click("One");
    await requestSubmit(button("One").form, button("One"));
    expect(saves).toEqual([["One", { action: "publish" }], ["One", { action: "publish" }]]);
    expect(prevented).toEqual([true, true]);
  });

  it("submits with the latest arguments when a rerender keeps the button", async () => {
    const { rerender } = render(<Post title="One" args={{ action: "publish" }} />);
    const node = button("One");
    await click("One");
    rerender(<Post title="One" args={{ action: "draft", notify: true }} />);
    await click("One");
    // Equal arguments in a new object.
    rerender(<Post title="One" args={{ action: "draft", notify: true }} />);
    await click("One");
    expect(button("One")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish" },
      { action: "draft", notify: true },
      { action: "draft", notify: true },
    ]);
  });

  it("forgets a button that stays without its props, until it gets them again", async () => {
    const { rerender } = render(<Post title="One" args={{ action: "publish" }} />);
    const node = button("One");
    rerender(<Post title="One" />);
    await click("One");
    rerender(<Post title="One" args={{ action: "draft" }} />);
    await click("One");
    expect(button("One")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([undefined, { action: "draft" }]);
    expect(prevented).toEqual([true, true]);
  });

  it("keeps the arguments of a button when another one with the same props goes away", async () => {
    const { rerender } = render(<Bars both />);
    await click("Top");
    rerender(<Bars both={false} />);
    await click("Bottom");
    expect(saves.map(([, intent]) => intent)).toEqual([{ action: "publish" }, { action: "publish" }]);
  });
});

describe("two instances in React", () => {
  it("keeps the arguments of one when the other's button changes", async () => {
    const { rerender } = render(<Pair args={{ action: "publish" }} />);
    rerender(<Pair args={{ action: "draft" }} />);
    await click("Two");
    await click("One");
    expect(saves).toEqual([
      ["Two", { action: "publish" }],
      ["One", { action: "draft" }],
    ]);
  });

  it("follows one button from form to form, and submits another form's button without arguments", async () => {
    const { rerender } = render(<Shared target="one" linked="one" />);
    const node = button("Save");
    await click("Save");
    rerender(<Shared target="two" linked="two" />);
    await click("Save");
    // The first form had this button before, but not any more.
    rerender(<Shared target="one" linked="two" />);
    await click("Save");
    expect(button("Save")).toBe(node);
    expect(saves).toEqual([
      ["One", { action: "publish" }],
      ["Two", { action: "publish" }],
      ["One", undefined],
    ]);
  });

  it("leaves the submit of a form in a portal to that form", async () => {
    render(<Page />);
    await click("Dialog");
    expect(saves).toEqual([["Dialog", { action: "draft" }]]);
    await click("Save page");
    expect(saves).toEqual([["Dialog", { action: "draft" }], ["Page", { action: "publish" }]]);
  });
});

describe("the fallback in React", () => {
  it("covers a submit without a button and a button without props, with the latest render's fallback", async () => {
    const { rerender } = render(<Strict fallback={{ action: "draft" }} />);
    await requestSubmit(button("Plain").form);
    await click("Plain");
    await click("Publish");
    rerender(<Strict fallback={{ action: "draft", notify: true }} />);
    await requestSubmit(button("Plain").form);
    expect(saves).toEqual([
      ["Strict", { action: "draft" }],
      ["Strict", { action: "draft" }],
      ["Strict", { action: "publish" }],
      ["Strict", { action: "draft", notify: true }],
    ]);
    expect(prevented).toEqual([true, true, true, true]);
  });
});

describe("useWebSubmit", () => {
  it("returns the same object on every render and submits the latest form", async () => {
    seen.clear();
    const { rerender } = render(<Switching second={false} />);
    await click("Save");
    // The memoized button doesn't render again.
    rerender(<Switching second />);
    await click("Save");
    expect(saves).toEqual([["One", { action: "publish" }], ["Two", { action: "publish" }]]);
    expect(seen.size).toBe(1);
  });

  it("submits a form from the standalone define, once while a submission is pending", async () => {
    const done: (() => void)[] = [];
    const note = define({ defaultValues: { text: "Hi" }, onSubmit: () => new Promise<void>((resolve) => { done.push(resolve); }) });
    function Note() {
      const { formProps, submitProps } = useWebSubmit(useForm(note));
      return (
        <form {...formProps}>
          <button {...submitProps()}>Save</button>
        </form>
      );
    }
    const { unmount } = render(<Note />);
    await click("Save");
    await click("Save");
    expect(done).toHaveLength(1);
    done[0]?.();
    await act(settle);
    await requestSubmit(button("Save").form);
    expect(done).toHaveLength(2);
    expect(prevented).toEqual([true, true, true]);
    unmount();
  });

  it("still runs the form's checks and focuses the first invalid field", async () => {
    const checked = forms.define({
      defaultValues: { title: "" },
      validate: { fields: fieldValidators({ title: (value: string) => (value ? undefined : { message: "Required" }) }) },
      onSubmit: (value, { intent }: { readonly intent: SaveArguments }) => { saves.push([value.title, intent]); },
    });
    function Checked() {
      const form = useForm(checked);
      const { formProps, submitProps } = useWebSubmit(form, { fallback: { action: "draft" } });
      const ref = useFieldRef(form.root.at("title"));
      return (
        <form {...form.formProps} {...formProps}>
          <input ref={ref} aria-label="title" />
          <button {...submitProps({ action: "publish" })}>Save</button>
          <button type="button" onClick={() => form.root.at("title").setValue("Post")}>Fill</button>
        </form>
      );
    }
    render(<Checked />);
    await click("Save");
    expect(saves).toEqual([]);
    expect(document.activeElement).toBe(screen.getByLabelText("title"));
    await click("Fill");
    await click("Save");
    expect(saves).toEqual([["Post", { action: "publish" }]]);
  });

  it("links the server's buttons when it hydrates", async () => {
    const page = <Post title="One" args={{ action: "publish" }} />;
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(page);
    expect(host.innerHTML).toBe('<form><button type="submit">One</button></form>');
    const served = button("One");
    const problems: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    act(() => { root = hydrateRoot(host, page, { onRecoverableError: (error) => { problems.push(error); } }); });
    await click("One");
    expect(button("One")).toBe(served);
    expect(saves).toEqual([["One", { action: "publish" }]]);
    expect(problems).toEqual([]);
    act(() => root?.unmount());
    host.remove();
  });

  it("composes with a handler of the page's own", async () => {
    const ids: string[] = [];
    function Logged() {
      const { formProps, submitProps } = usePost("One");
      const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        ids.push(event.currentTarget.id);
        formProps.onSubmit(event);
      };
      return (
        <form id="logged" onSubmit={onSubmit}>
          <button {...submitProps({ action: "draft" })}>Save</button>
        </form>
      );
    }
    render(<Logged />);
    await click("Save");
    expect(ids).toEqual(["logged"]);
    expect(saves).toEqual([["One", { action: "draft" }]]);
  });
});
