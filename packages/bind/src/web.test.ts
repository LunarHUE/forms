// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { withFields } from "../../core/src/define/with-fields.js";
import { mountFields, withOutput } from "../../core/src/define/with-output.js";
import { withSubmission } from "../../core/src/define/with-submission.js";
import { field, validate } from "../../core/src/fields/field.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { webSubmit, type WebFormProps, type WebSubmitProps } from "./web.js";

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

/** Puts a `<form>` on the page and collects its submit events once every listener on it has run. */
function render({ onSubmit }: WebFormProps) {
  const element = document.createElement("form");
  const events: SubmitEvent[] = [];
  element.addEventListener("submit", onSubmit);
  element.addEventListener("submit", (event) => { events.push(event); });
  document.body.append(element);
  return { element, events };
}

function button(parent: HTMLElement, props?: WebSubmitProps) {
  const element = document.createElement("button");
  if (props) element.type = props.type;
  props?.ref(element);
  parent.append(element);
  return element;
}

/** jsdom has no implicit submission. This does what HTML says Enter in a text input does. */
function pressEnter(form: HTMLFormElement) {
  const first = [...form.elements].find((element) => element instanceof HTMLButtonElement && element.type === "submit");
  if (first instanceof HTMLButtonElement) first.click();
  else form.requestSubmit();
}

const settled = () => new Promise((done) => { setTimeout(done); });

afterEach(() => { document.body.replaceChildren(); });

describe("submitProps", () => {
  it("submits once with the clicked button's arguments and stops the native submit", async () => {
    const { onSubmit, web } = setup();
    const { element, events } = render(web.formProps);
    const at = new Date(0);
    button(element, web.submitProps());
    const publish = button(element, web.submitProps({ action: "publish", at }));
    const before = element.outerHTML;

    publish.click();
    await settled();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ title: "Post" }, { action: "publish", at });
    expect(onSubmit.mock.calls[0]?.[1].at).toBe(at);
    expect(events.map((event) => [event.submitter, event.defaultPrevented])).toEqual([[publish, true]]);
    expect(element.outerHTML).toBe(before);
    expect([publish.name, publish.value, Object.keys(publish.dataset)]).toEqual(["", "", []]);
  });

  it("uses the default button for Enter", async () => {
    const { onSubmit, web } = setup();
    const { element } = render(web.formProps);
    button(element, web.submitProps({ action: "publish" }));
    button(element, web.submitProps({ action: "draft" }));
    pressEnter(element);
    await settled();
    expect(onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "publish" }]]);
  });

  it("works for requestSubmit(button) and for a button outside the form", async () => {
    const { onSubmit, web } = setup();
    const { element } = render(web.formProps);
    element.id = "post";
    const outside = button(document.body, web.submitProps({ action: "publish" }));
    outside.setAttribute("form", "post");
    element.requestSubmit(outside);
    await settled();
    outside.click();
    await settled();
    expect(onSubmit.mock.calls.map(([, intent]) => intent)).toEqual([{ action: "publish" }, { action: "publish" }]);
  });

  it("follows a button to its next props, and forgets one without any", async () => {
    const { onSubmit, web } = setup();
    const { element } = render(web.formProps);
    const first = web.submitProps({ action: "draft", at: new Date(1) });
    const save = button(element, first);
    // What a rerender does with a new ref.
    first.ref(null);
    const next = web.submitProps({ action: "publish" });
    next.ref(save);
    save.click();
    await settled();
    next.ref(null);
    save.click();
    await settled();
    expect(onSubmit.mock.calls.map(([, intent]) => intent)).toEqual([{ action: "publish" }, { action: "draft" }]);
  });
});

describe("without a button of its own", () => {
  it("submits with the form's defaults", async () => {
    const { onSubmit, web } = setup();
    const { element, events } = render(web.formProps);
    pressEnter(element);
    await settled();
    button(element).click();
    await settled();
    expect(events[0]?.submitter).toBeNull();
    expect(events.every((event) => event.defaultPrevented)).toBe(true);
    expect(onSubmit.mock.calls.map(([, intent]) => intent)).toEqual([{ action: "draft" }, { action: "draft" }]);
  });

  it("submits with the fallback when the arguments are required", async () => {
    const intents: SaveArguments[] = [];
    const definition = define({ defaultValues: { title: "" }, onSubmit: (_, { intent }) => { intents.push(intent); } });
    const { form } = mountForm({ definition, engine });
    const web = webSubmit(form, { fallback: { action: "draft" } });
    const { element } = render(web.formProps);
    const publish = button(element, web.submitProps({ action: "publish" }));
    element.requestSubmit();
    await settled();
    publish.click();
    await settled();
    expect(intents).toEqual([{ action: "draft" }, { action: "publish" }]);
  });
});

describe("formProps", () => {
  it("joins the pending submission on a second click", async () => {
    let finish: (() => void) | undefined;
    const { form, onSubmit, web } = setup(() => new Promise<void>((done) => { finish = done; }));
    const { element, events } = render(web.formProps);
    const publish = button(element, web.submitProps({ action: "publish" }));
    const draft = button(element, web.submitProps());
    publish.click();
    draft.click();
    await settled();
    expect(events.map((event) => event.defaultPrevented)).toEqual([true, true]);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    finish?.();
    await settled();
    expect(form.status.get()).toEqual({ status: "succeeded", intent: { action: "publish" }, result: undefined });
  });

  it("keeps instances apart", async () => {
    const [one, two] = [setup(), setup()];
    const [first, second] = [render(one.web.formProps), render(two.web.formProps)];
    button(first.element, one.web.submitProps({ action: "publish" })).click();
    // The other form's button isn't one of this form's.
    button(second.element, one.web.submitProps({ action: "publish" })).click();
    await settled();
    expect(one.onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "publish" }]]);
    expect(two.onSubmit.mock.calls).toEqual([[{ title: "Post" }, { action: "draft" }]]);
  });

  it("reads React's nativeEvent and ignores a form that bubbles through a portal", async () => {
    const { onSubmit, web } = setup();
    const target = document.createElement("form");
    const publish = button(target, web.submitProps({ action: "publish" }));
    const nativeEvent = new SubmitEvent("submit", { submitter: publish });
    const preventDefault = vi.fn<() => void>();
    web.formProps.onSubmit({ target: document.createElement("form"), currentTarget: target, nativeEvent, preventDefault });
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
    const { element } = render(web.formProps);
    const publish = button(element, web.submitProps({ action: "publish" }));
    publish.click();
    await settled();
    expect(form.status.get()).toEqual({ status: "invalid", reason: "validation", intent: { action: "publish" } });
    expect(saves).toEqual([]);
    form.field("title").setValue("Post");
    publish.click();
    await settled();
    expect(saves).toEqual([[{ title: "Post" }, { action: "publish" }]]);
  });
});
