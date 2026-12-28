import { beforeEach, expect, it, vi } from "vitest";
import * as calls from "#solid";
import {
  createFieldState,
  createForm,
  createWebSubmit,
  define,
  field,
  pipe,
  validate,
  withFields,
  withReject,
  withSubmission,
  withValidation,
} from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";

// A form whose buttons submit arguments of their own, and whose `onSubmit` can reject fields.

interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

const save = vi.fn<(title: string, intent: SaveArguments | undefined) => string | undefined>();
beforeEach(() => {
  save.mockReset();
});

const fields = { title: field("", validate((value: string) => (value ? undefined : { message: "Required" }))) };
const post = pipe(define, withFields, withValidation, withSubmission<SaveArguments>())(
  (props: { readonly action: SaveArguments["action"] }) => ({
    fields,
    defaultValues: { title: "Notes" },
    submitDefaults: { action: props.action, notify: false },
    onSubmit: async ({ title }, { intent, reject }) => {
      const taken = save(title, intent);
      if (taken) reject({ title: { message: taken } });
      return `${intent.action} ${title}`;
    },
  }),
);

function Post() {
  const form = createForm(post, { action: "draft" });
  const { handleSubmit, submitProps } = createWebSubmit(form);
  const title = createFieldState(form.field("title"));
  const shown = () => {
    const submission = form.status();
    return submission.status === "idle" ? "idle" : `${submission.status} ${submission.intent.action}`;
  };
  return (
    <form onSubmit={handleSubmit}>
      <input value={title().value} onInput={(event) => form.field("title").setValue(event.currentTarget.value)} />
      <p>{title().errors.map(({ message }) => message).join()}</p>
      <button class="save" {...submitProps()}>Save</button>
      <button class="publish" {...submitProps({ action: "publish", notify: true })}>Publish</button>
      <output>{shown()}</output>
    </form>
  );
}

const status = (host: ParentNode) => getAs(host, "output", HTMLElement).textContent;
const errors = (host: ParentNode) => getAs(host, "p", HTMLElement).textContent;

async function press(host: ParentNode, name: string) {
  getAs(host, `.${name}`, HTMLButtonElement).click();
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  await settle();
}

it("submits with the arguments of the pressed button, over the instance's defaults", async () => {
  const { host } = mount(() => <Post />);
  expect(status(host)).toBe("idle");
  await press(host, "save");
  expect(status(host)).toBe("succeeded draft");
  await press(host, "publish");
  expect(status(host)).toBe("succeeded publish");
  expect(save.mock.calls).toEqual([
    ["Notes", { action: "draft", notify: false }],
    ["Notes", { action: "publish", notify: true }],
  ]);
});

it("shows which button's submission was invalid or rejected, and the errors on the field", async () => {
  const { host } = mount(() => <Post />);
  typeText(get(host, "input"), "");
  await press(host, "publish");
  expect([status(host), errors(host)]).toEqual(["invalid publish", "Required"]);
  expect(save).not.toHaveBeenCalled();

  save.mockReturnValueOnce("Taken");
  typeText(get(host, "input"), "Lab");
  await press(host, "publish");
  expect([status(host), errors(host)]).toEqual(["rejected publish", "Taken"]);
  await press(host, "save");
  expect([status(host), errors(host)]).toEqual(["succeeded draft", ""]);
});

it("rejects fields of a form whose submit takes nothing", async () => {
  const note = pipe(define, withReject)({
    defaultValues: { title: "Notes" },
    onSubmit: ({ title }, { intent, reject }) => {
      const taken = save(title, intent);
      if (taken) reject({ title: { message: taken } });
    },
  });
  function Note() {
    const form = createForm(note);
    const { handleSubmit, submitProps } = createWebSubmit(form);
    const title = createFieldState(form.field("title"));
    return (
      <form onSubmit={handleSubmit}>
        <p>{title().errors.map(({ message }) => message).join()}</p>
        <button class="save" {...submitProps()}>Save</button>
        <output>{form.status().status}</output>
      </form>
    );
  }
  save.mockReturnValueOnce("Taken");
  const { host } = mount(() => <Note />);
  await press(host, "save");
  expect([status(host), errors(host)]).toEqual(["rejected", "Taken"]);
  expect(save.mock.calls).toEqual([["Notes", undefined]]);
});

it("does not allocate a mount effect just for submission arguments", () => {
  const mounted = vi.spyOn(calls, "onMounted");
  mount(() => <Post />);
  expect(mounted).not.toHaveBeenCalled();
});
