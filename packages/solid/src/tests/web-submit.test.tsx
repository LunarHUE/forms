import { createSignal, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createForm, createForms, createWebSubmit, define } from "../index.js";
import { getAs, mount, settle } from "./dom.js";

// `createWebSubmit` with Solid's own spreads, refs and events, all through the
// package's entry. The Solid 1 projects run it against `./v1`.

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

const createPost = (title: string) => createWebSubmit(createForm(post, { title }));

const button = (host: ParentNode, id: string) => getAs(host, `#${id}`, HTMLButtonElement);

/** Lets a submission reach `onSubmit` and settle. */
const submitted = () => new Promise<void>((done) => { setTimeout(done); });

async function click(host: ParentNode, id: string) {
  button(host, id).click();
  await submitted();
}

describe("submitProps in Solid", () => {
  it("submits with the mounted button's arguments and writes none of them to the button", async () => {
    const { host } = mount(() => {
      const web = createPost("One");
      return (
        <form {...web.formProps}>
          <button id="save" {...web.submitProps({ action: "publish" })} />
        </form>
      );
    });
    expect(button(host, "save").outerHTML).toBe('<button id="save" type="submit"></button>');
    await click(host, "save");
    button(host, "save").form?.requestSubmit(button(host, "save"));
    await submitted();
    expect(saves).toEqual([["One", { action: "publish" }], ["One", { action: "publish" }]]);
    expect(prevented).toEqual([true, true]);
  });

  it("submits with the latest arguments when a signal changes them on one button", async () => {
    const [args, setArgs] = createSignal<SaveArguments>({ action: "publish" });
    const { host } = mount(() => {
      const web = createPost("One");
      return (
        <form {...web.formProps}>
          <button id="save" {...web.submitProps(args())} />
        </form>
      );
    });
    const node = button(host, "save");
    await click(host, "save");
    setArgs({ action: "draft", notify: true });
    await settle();
    await click(host, "save");
    setArgs({ action: "draft" });
    await settle();
    await click(host, "save");
    expect(button(host, "save")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish" },
      { action: "draft", notify: true },
      { action: "draft" },
    ]);
    expect(prevented).toEqual([true, true, true]);
  });

  it("forgets a button that stays without its props, until it gets them again", async () => {
    const [args, setArgs] = createSignal<SaveArguments | undefined>({ action: "publish" });
    const props = (web: ReturnType<typeof createPost>) => {
      const current = args();
      return current ? web.submitProps(current) : {};
    };
    const { host } = mount(() => {
      const web = createPost("One");
      return (
        <form {...web.formProps}>
          <button id="save" {...props(web)} />
        </form>
      );
    });
    const node = button(host, "save");
    await click(host, "save");
    for (const next of [undefined, { action: "draft" }, { action: "publish", notify: true }, undefined] as const) {
      setArgs(next);
      await settle();
      await click(host, "save");
    }
    expect(button(host, "save")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish" },
      undefined,
      { action: "draft" },
      { action: "publish", notify: true },
      undefined,
    ]);
    expect(prevented).toEqual([true, true, true, true, true]);
  });

  it("does the same for props made once, outside the spread", async () => {
    const [linked, setLinked] = createSignal(true);
    const { host } = mount(() => {
      const web = createPost("One");
      const publish = web.submitProps({ action: "publish" });
      return (
        <form {...web.formProps}>
          <button id="save" {...(linked() ? publish : {})} />
        </form>
      );
    });
    for (const next of [false, true]) {
      setLinked(next);
      await settle();
      await click(host, "save");
    }
    expect(saves.map(([, intent]) => intent?.action)).toEqual([undefined, "publish"]);
  });

  it("keeps the arguments when only another prop of the button changes", async () => {
    const [title, setTitle] = createSignal("Before");
    const { host } = mount(() => {
      const web = createPost("One");
      const publish = web.submitProps({ action: "publish" });
      return (
        <form {...web.formProps}>
          <button id="inline" {...web.submitProps({ action: "publish" })} title={title()} />
          <button id="once" {...publish} title={title()} />
          <button id="spread" {...publish} {...{ title: title() }} />
        </form>
      );
    });
    setTitle("After");
    await settle();
    for (const id of ["inline", "once", "spread"]) {
      expect(button(host, id).title).toBe("After");
      await click(host, id);
    }
    expect(saves.map(([, intent]) => intent?.action)).toEqual(["publish", "publish", "publish"]);
  });
});

describe("two instances in Solid", () => {
  it("keeps the arguments of one when the other's button changes", async () => {
    const [args, setArgs] = createSignal<SaveArguments>({ action: "publish" });
    const { host } = mount(() => {
      const one = createPost("One");
      const two = createPost("Two");
      return (
        <>
          <form {...one.formProps}>
            <button id="one" {...one.submitProps(args())} />
          </form>
          <form {...two.formProps}>
            <button id="two" {...two.submitProps({ action: "publish" })} />
          </form>
        </>
      );
    });
    setArgs({ action: "draft" });
    await settle();
    await click(host, "two");
    await click(host, "one");
    expect(saves).toEqual([
      ["Two", { action: "publish" }],
      ["One", { action: "draft" }],
    ]);
  });

  it("follows one button from form to form, and submits another form's button without arguments", async () => {
    const [target, setTarget] = createSignal<"first" | "second">("first");
    const { host } = mount(() => {
      const webs = { first: createPost("One"), second: createPost("Two") };
      return (
        <>
          <form id="first" {...webs.first.formProps} />
          <form id="second" {...webs.second.formProps} />
          <button id="save" {...webs[target()].submitProps({ action: "publish" })} form={target()} />
          <button id="foreign" {...webs.first.submitProps({ action: "publish" })} form="second" />
        </>
      );
    });
    const node = button(host, "save");
    await click(host, "save");
    setTarget("second");
    await settle();
    await click(host, "save");
    await click(host, "foreign");
    expect(button(host, "save")).toBe(node);
    expect(saves).toEqual([
      ["One", { action: "publish" }],
      ["Two", { action: "publish" }],
      ["Two", undefined],
    ]);
  });
});

describe("the fallback in Solid", () => {
  it("covers a submit without a button and a button without props, and can follow a signal", async () => {
    const [ready, setReady] = createSignal(false);
    const [notify, setNotify] = createSignal(false);
    const { host } = mount(() => {
      const form = createForm(strict);
      const web = createWebSubmit(form, {
        get fallback() {
          return { action: "draft", notify: notify() } as const;
        },
      });
      return (
        <form {...form.formProps} {...web.formProps}>
          <Show when={ready()} fallback={<button id="plain" type="submit" />}>
            <button id="publish" {...web.submitProps({ action: "publish" })} />
          </Show>
        </form>
      );
    });
    getAs(host, "form", HTMLFormElement).requestSubmit();
    await submitted();
    await click(host, "plain");
    setReady(true);
    await settle();
    await click(host, "publish");
    setReady(false);
    setNotify(true);
    await settle();
    await click(host, "plain");
    expect(saves).toEqual([
      ["Strict", { action: "draft", notify: false }],
      ["Strict", { action: "draft", notify: false }],
      ["Strict", { action: "publish" }],
      ["Strict", { action: "draft", notify: true }],
    ]);
    expect(prevented).toEqual([true, true, true, true]);
  });
});

describe("a form from the standalone define", () => {
  it("submits without arguments, once while a submission is pending", async () => {
    const done: (() => void)[] = [];
    const note = define({ defaultValues: { text: "Hi" }, onSubmit: () => new Promise<void>((resolve) => { done.push(resolve); }) });
    const { host } = mount(() => {
      const { formProps, submitProps } = createWebSubmit(createForm(note));
      return (
        <form {...formProps}>
          <button id="save" {...submitProps()} />
        </form>
      );
    });
    await click(host, "save");
    await click(host, "save");
    expect(done).toHaveLength(1);
    done[0]?.();
    await submitted();
    getAs(host, "form", HTMLFormElement).requestSubmit();
    await submitted();
    expect(done).toHaveLength(2);
    expect(prevented).toEqual([true, true, true]);
  });
});
