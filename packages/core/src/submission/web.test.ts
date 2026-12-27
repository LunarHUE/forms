import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../define/definition.js";
import { mountForm } from "../define/headless.js";
import { pipe } from "../define/pipe.js";
import { withFields } from "../define/with-fields.js";
import { mountFields, withOutput } from "../define/with-output.js";
import { withSubmission } from "../define/with-submission.js";
import { field, validate } from "../fields/field.js";
import { createSubmissionEngine as engine } from "./engine.js";
import { webSubmit, type WebFormProps, type WebSubmitProps } from "./web.js";

// Core has no DOM, so plain objects stand in for elements and events. The
// adapters' web-submit tests click real buttons in real forms.

declare function setTimeout(run: () => void, ms: number): unknown;

interface SaveArguments {
  action: "draft" | "publish";
  at?: Date;
}
type Save = (values: { title: string }, intent: SaveArguments) => unknown;

const define = pipe(defineForm, withSubmission<SaveArguments>());

/** A form whose arguments have defaults, and its `onSubmit`. */
function setup(save: Save = () => undefined) {
  const onSubmit = vi.fn<Save>(save);
  const definition = define({
    defaultValues: { title: "Post" },
    submitDefaults: { action: "draft" },
    onSubmit: (values, { intent }) => onSubmit(values, intent),
  });
  const { form } = mountForm({ definition, engine });
  return { form, onSubmit, web: webSubmit(form) };
}

/** Stands in for a `<button>`, linked if it gets props. */
function button(props?: WebSubmitProps): object {
  const element = {};
  props?.ref(element);
  return element;
}

/** Sends a submit event, as a browser does, and waits for the submission. Returns whether it was prevented. */
async function send({ onSubmit }: WebFormProps, submitter: object | null = null) {
  const form = {};
  const preventDefault = vi.fn<() => void>();
  onSubmit({ target: form, currentTarget: form, submitter, preventDefault });
  await settled();
  return preventDefault.mock.calls.length === 1;
}

const settled = () => new Promise<void>((done) => { setTimeout(done, 0); });

describe("submitProps", () => {
  it("submits once with the submitter's arguments and stops the native submit", async () => {
    const { onSubmit, web } = setup();
    const at = new Date(0);
    button(web.submitProps());
    const publish = button(web.submitProps({ action: "publish", at }));
    expect(await send(web.formProps, publish)).toBe(true);
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ title: "Post" }, { action: "publish", at });
    expect(onSubmit.mock.calls[0]?.[1].at).toBe(at);
    expect(publish).toEqual({});
  });

  it("follows a button to its next props, and forgets one without any", async () => {
    const { onSubmit, web } = setup();
    const first = web.submitProps({ action: "draft", at: new Date(1) });
    const save = button(first);
    // What a rerender does with a new ref.
    first.ref(null);
    const next = web.submitProps({ action: "publish" });
    next.ref(save);
    await send(web.formProps, save);
    next.ref(null);
    await send(web.formProps, save);
    expect(onSubmit.mock.calls.map(([, intent]) => intent)).toEqual([{ action: "publish" }, { action: "draft" }]);
  });

  it("keeps a button's new arguments when its old ref is told late", async () => {
    const { onSubmit, web } = setup();
    const first = web.submitProps();
    const save = button(first);
    web.submitProps({ action: "publish" }).ref(save);
    first.ref(null);
    await send(web.formProps, save);
    expect(onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "publish" }]]);
  });

  it("keeps the arguments that two buttons share until both are gone", async () => {
    const { onSubmit, web } = setup();
    const publish = web.submitProps({ action: "publish" });
    const [top, bottom] = [button(publish), button(publish)];
    publish.ref(null);
    await send(web.formProps, top);
    await send(web.formProps, bottom);
    publish.ref(null);
    // One null too many, as from a ref that was never given an element.
    publish.ref(null);
    await send(web.formProps, top);
    await send(web.formProps, bottom);
    publish.ref(top);
    await send(web.formProps, top);
    expect(onSubmit.mock.calls.map(([, { action }]) => action)).toEqual(["publish", "publish", "draft", "draft", "publish"]);
  });
});

describe("without a button of its own", () => {
  it("submits with the form's defaults", async () => {
    const { onSubmit, web } = setup();
    expect([await send(web.formProps), await send(web.formProps, button())]).toEqual([true, true]);
    expect(onSubmit.mock.calls.map(([, intent]) => intent)).toEqual([{ action: "draft" }, { action: "draft" }]);
  });

  it("submits with the current fallback when the arguments are required", async () => {
    const intents: SaveArguments[] = [];
    const definition = define({ defaultValues: { title: "" }, onSubmit: (_, { intent }) => { intents.push(intent); } });
    const { form } = mountForm({ definition, engine });
    const options: { fallback: SaveArguments } = { fallback: { action: "draft" } };
    const web = webSubmit(form, options);
    await send(web.formProps);
    await send(web.formProps, button(web.submitProps({ action: "publish" })));
    options.fallback = { action: "publish", at: new Date(0) };
    await send(web.formProps);
    expect(intents).toEqual([{ action: "draft" }, { action: "publish" }, { action: "publish", at: new Date(0) }]);
  });
});

describe("formProps", () => {
  it("joins the pending submission on a second submit", async () => {
    let finish: (() => void) | undefined;
    const { form, onSubmit, web } = setup(() => new Promise<void>((done) => { finish = done; }));
    expect(await send(web.formProps, button(web.submitProps({ action: "publish" })))).toBe(true);
    expect(await send(web.formProps, button(web.submitProps()))).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    finish?.();
    await settled();
    expect(form.status.get()).toEqual({ status: "succeeded", intent: { action: "publish" }, result: undefined });
  });

  it("keeps instances apart", async () => {
    const [one, two] = [setup(), setup()];
    const publish = button(one.web.submitProps({ action: "publish" }));
    await send(one.web.formProps, publish);
    // The other form's button isn't one of this form's.
    await send(two.web.formProps, publish);
    expect(one.onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "publish" }]]);
    expect(two.onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "draft" }]]);
  });

  it("reads React's nativeEvent and ignores a form that bubbles through a portal", async () => {
    const { onSubmit, web } = setup();
    const target = {};
    const nativeEvent = { submitter: button(web.submitProps({ action: "publish" })) };
    const preventDefault = vi.fn<() => void>();
    web.formProps.onSubmit({ target: {}, currentTarget: target, nativeEvent, preventDefault });
    await settled();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    web.formProps.onSubmit({ target, currentTarget: target, nativeEvent, preventDefault });
    await settled();
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "publish" }]]);
  });

  it("submits a mountFields form, whose checks still run", async () => {
    const saves: unknown[] = [];
    const team = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>());
    const definition = team({
      fields: { title: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) },
      submitDefaults: { action: "draft" },
      onSubmit: (values, { intent }) => { saves.push([values, intent]); },
    });
    const { form } = mountFields({ definition, engine });
    const web = webSubmit(form);
    const publish = button(web.submitProps({ action: "publish" }));
    await send(web.formProps, publish);
    expect(form.status.get()).toEqual({ status: "invalid", reason: "validation", intent: { action: "publish" } });
    expect(saves).toEqual([]);
    form.field("title").setValue("Post");
    await send(web.formProps, publish);
    expect(saves).toEqual([[{ title: "Post" }, { action: "publish" }]]);
  });
});
