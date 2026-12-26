import { createSignal, onCleanup, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// Relative, because core doesn't export these yet.
import { defineForm } from "../../../core/src/define/definition.js";
import { mountForm } from "../../../core/src/define/headless.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withSubmission } from "../../../core/src/define/with-submission.js";
import { createSubmissionEngine as engine } from "../../../core/src/submission/engine.js";
import { getAs, mount, settle } from "./dom.js";
import { createWebSubmit } from "./headless-form.js";

// `webSubmit` with Solid's own spreads, refs and events, through the adapter in
// headless-form.ts.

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

/** Mounts a form that is disposed with the component calling this. */
function createPost(title: string) {
  const { form, dispose } = mountForm({ definition: post, engine }, { title });
  onCleanup(dispose);
  return createWebSubmit(form);
}

const button = (host: ParentNode, id: string) => getAs(host, `#${id}`, HTMLButtonElement);

/** Lets a submission reach `onSubmit` and settle. */
const submitted = () => new Promise<void>((done) => { setTimeout(done); });

async function click(host: ParentNode, id: string) {
  button(host, id).click();
  await submitted();
}

describe("submitProps in Solid", () => {
  it("submits with the mounted button's arguments and the form's defaults", async () => {
    const { host } = mount(() => {
      const web = createPost("One");
      return (
        <form {...web.formProps}>
          <button id="save" {...web.submitProps({ action: "publish" })} />
        </form>
      );
    });
    await click(host, "save");
    expect(saves).toEqual([["One", { action: "publish", notify: false }]]);
    expect(prevented).toEqual([true]);
  });

  it("submits with the latest arguments when a signal changes them on one button", async () => {
    const [overrides, setOverrides] = createSignal<Partial<SaveArguments>>({ action: "publish" });
    const { host } = mount(() => {
      const web = createPost("One");
      return (
        <form {...web.formProps}>
          <button id="save" {...web.submitProps(overrides())} />
        </form>
      );
    });
    const node = button(host, "save");
    await click(host, "save");
    setOverrides({ action: "draft", notify: true });
    await settle();
    await click(host, "save");
    setOverrides({});
    await settle();
    await click(host, "save");
    expect(button(host, "save")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish", notify: false },
      { action: "draft", notify: true },
      { action: "draft", notify: false },
    ]);
    expect(prevented).toEqual([true, true, true]);
  });

  it("forgets a button that stays without its props, until it gets them again", async () => {
    const [overrides, setOverrides] = createSignal<Partial<SaveArguments> | undefined>({ action: "publish" });
    const props = (web: ReturnType<typeof createPost>) => {
      const current = overrides();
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
    for (const next of [undefined, { notify: true }, { action: "publish", notify: true }, undefined] as const) {
      setOverrides(next);
      await settle();
      await click(host, "save");
    }
    expect(button(host, "save")).toBe(node);
    expect(saves.map(([, intent]) => intent)).toEqual([
      { action: "publish", notify: false },
      { action: "draft", notify: false },
      { action: "draft", notify: true },
      { action: "publish", notify: true },
      { action: "draft", notify: false },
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
    expect(saves.map(([, intent]) => intent.action)).toEqual(["draft", "publish"]);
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
    expect(saves.map(([, intent]) => intent.action)).toEqual(["publish", "publish", "publish"]);
  });
});

describe("two instances in Solid", () => {
  it("keeps the arguments of one when the other's button changes", async () => {
    const [overrides, setOverrides] = createSignal<Partial<SaveArguments>>({ action: "publish" });
    const { host } = mount(() => {
      const one = createPost("One");
      const two = createPost("Two");
      return (
        <>
          <form {...one.formProps}>
            <button id="one" {...one.submitProps(overrides())} />
          </form>
          <form {...two.formProps}>
            <button id="two" {...two.submitProps({ action: "publish" })} />
          </form>
        </>
      );
    });
    setOverrides({ notify: true });
    await settle();
    await click(host, "two");
    await click(host, "one");
    expect(saves).toEqual([
      ["Two", { action: "publish", notify: false }],
      ["One", { action: "draft", notify: true }],
    ]);
  });

  it("follows one button from form to form, and falls back for another form's button", async () => {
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
      ["One", { action: "publish", notify: false }],
      ["Two", { action: "publish", notify: false }],
      ["Two", { action: "draft", notify: false }],
    ]);
  });
});

describe("the fallback in Solid", () => {
  it("covers a submit without a button and a button without props, when arguments are required", async () => {
    const [ready, setReady] = createSignal(false);
    const { host } = mount(() => {
      const { form, dispose } = mountForm({ definition: strict, engine });
      onCleanup(dispose);
      const web = createWebSubmit(form, { fallback: { action: "draft", notify: true } });
      return (
        <form {...web.formProps}>
          <Show when={ready()} fallback={<button id="plain" type="submit" />}>
            <button id="publish" {...web.submitProps({ action: "publish", notify: false })} />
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
    await settle();
    await click(host, "plain");
    const fallback = ["Strict", { action: "draft", notify: true }];
    expect(saves).toEqual([fallback, fallback, ["Strict", { action: "publish", notify: false }], fallback]);
    expect(prevented).toEqual([true, true, true, true]);
  });
});
