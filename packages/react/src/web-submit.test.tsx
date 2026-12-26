import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// Relative, because bind and core don't export these yet.
import { webSubmit } from "../../bind/src/web.js";
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withSubmission } from "../../core/src/define/with-submission.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { settle } from "./test/helpers.js";

// `webSubmit` with React's own refs and events. Testing Library renders under
// StrictMode, which also detaches and attaches every ref again on mount.

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

/** The title and the arguments of each submission that reached `onSubmit`. */
const saves: [title: string, intent: SaveArguments][] = [];
/** Whether each submit event was prevented by the time it reached the document. */
const prevented: boolean[] = [];
const record = (event: Event) => { prevented.push(event.defaultPrevented); };

beforeEach(() => {
  saves.length = 0;
  prevented.length = 0;
  document.addEventListener("submit", record);
});
afterEach(() => { document.removeEventListener("submit", record); });

const define = pipe(defineForm, withSubmission<SaveArguments>());
const post = define(({ title }: { readonly title: string }) => ({
  defaultValues: { title },
  submitDefaults: { action: "draft", notify: false },
  onSubmit: (values, { intent }) => { saves.push([values.title, intent]); },
}));
/** Its `submit` needs whole arguments. */
const strict = define({
  defaultValues: { title: "Strict" },
  onSubmit: (values, { intent }) => { saves.push([values.title, intent]); },
});

const usePost = (title: string) => useState(() => webSubmit(mountForm({ definition: post, engine }, { title }).form))[0];

interface PostProps {
  readonly title: string;
  /** What the button submits with. Without it, the button gets no `submitProps`. */
  readonly overrides?: Partial<SaveArguments>;
}

function Post({ title, overrides }: PostProps) {
  const web = usePost(title);
  return (
    <form {...web.formProps}>
      <button {...(overrides ? web.submitProps(overrides) : {})}>{title}</button>
    </form>
  );
}

/** Two forms, where only the first one's button changes. */
function Pair({ overrides }: { readonly overrides: Partial<SaveArguments> }) {
  return (
    <>
      <Post title="One" overrides={overrides} />
      <Post title="Two" overrides={{ action: "publish" }} />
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

function Strict() {
  const [web] = useState(() =>
    webSubmit(mountForm({ definition: strict, engine }).form, { fallback: { action: "draft", notify: true } }),
  );
  return (
    <form aria-label="strict" {...web.formProps}>
      <button {...web.submitProps({ action: "publish", notify: false })}>Publish</button>
      <button type="submit">Plain</button>
    </form>
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

async function click(name: string) {
  fireEvent.click(button(name));
  await act(settle);
}

describe("submitProps in React", () => {
  it("submits with the mounted button's arguments and the form's defaults", async () => {
    render(<Post title="One" overrides={{ action: "publish" }} />);
    await click("One");
    expect(saves).toEqual([["One", { action: "publish", notify: false }]]);
    expect(prevented).toEqual([true]);
  });

  it("submits with the latest arguments when a rerender keeps the button", async () => {
    const { rerender } = render(<Post title="One" overrides={{ action: "publish" }} />);
    const node = button("One");
    await click("One");
    rerender(<Post title="One" overrides={{ action: "draft", notify: true }} />);
    await click("One");
    // Equal arguments in a new object.
    rerender(<Post title="One" overrides={{ action: "draft", notify: true }} />);
    await click("One");
    rerender(<Post title="One" overrides={{}} />);
    await click("One");
    expect(button("One")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish", notify: false },
      { action: "draft", notify: true },
      { action: "draft", notify: true },
      { action: "draft", notify: false },
    ]);
  });

  it("forgets a button that stays without its props, until it gets them again", async () => {
    const { rerender } = render(<Post title="One" overrides={{ action: "publish" }} />);
    const node = button("One");
    rerender(<Post title="One" />);
    await click("One");
    rerender(<Post title="One" overrides={{ notify: true }} />);
    await click("One");
    expect(button("One")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "draft", notify: false },
      { action: "draft", notify: true },
    ]);
    expect(prevented).toEqual([true, true]);
  });
});

describe("two instances in React", () => {
  it("keeps the arguments of one when the other's button changes", async () => {
    const { rerender } = render(<Pair overrides={{ action: "publish" }} />);
    rerender(<Pair overrides={{ notify: true }} />);
    await click("Two");
    await click("One");
    expect(saves).toEqual([
      ["Two", { action: "publish", notify: false }],
      ["One", { action: "draft", notify: true }],
    ]);
  });

  it("follows one button from form to form, and falls back for another form's button", async () => {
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
      ["One", { action: "publish", notify: false }],
      ["Two", { action: "publish", notify: false }],
      ["One", { action: "draft", notify: false }],
    ]);
  });
});

describe("the fallback in React", () => {
  it("covers a submit without a button and a button without props, when arguments are required", async () => {
    render(<Strict />);
    act(() => { screen.getByRole<HTMLFormElement>("form", { name: "strict" }).requestSubmit(); });
    await act(settle);
    await click("Plain");
    await click("Publish");
    expect(saves).toEqual([
      ["Strict", { action: "draft", notify: true }],
      ["Strict", { action: "draft", notify: true }],
      ["Strict", { action: "publish", notify: false }],
    ]);
    expect(prevented).toEqual([true, true, true]);
  });
});
