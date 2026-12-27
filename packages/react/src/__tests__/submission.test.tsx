import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import {
  define,
  field,
  pipe,
  useFieldState,
  useForm,
  useSubmitStatus,
  useWebSubmit,
  validate,
  withFields,
  withReject,
  withSubmission,
  withValidation,
} from "../index.js";
import { settle } from "./helpers.js";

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
  const form = useForm(post, { action: "draft" });
  const { handleSubmit, submitProps } = useWebSubmit(form);
  const { value, errors } = useFieldState(form.field("title"));
  const submission = useSubmitStatus(form);
  return (
    <form aria-label="post" onSubmit={handleSubmit}>
      <input aria-label="title" value={value} onChange={(event) => form.field("title").setValue(event.target.value)} />
      <p data-testid="errors">{errors.map(({ message }) => message).join()}</p>
      <button {...submitProps()}>Save</button>
      <button {...submitProps({ action: "publish", notify: true })}>Publish</button>
      <output>{submission.status === "idle" ? "idle" : `${submission.status} ${submission.intent.action}`}</output>
    </form>
  );
}

const status = () => screen.getByRole("status").textContent;
const errors = () => screen.getByTestId("errors").textContent;
const type = (value: string) => fireEvent.change(screen.getByLabelText("title"), { target: { value } });

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  });
}

it("submits with the arguments of the pressed button, over the instance's defaults", async () => {
  render(<Post />);
  expect(status()).toBe("idle");
  await press("Save");
  expect(status()).toBe("succeeded draft");
  await press("Publish");
  expect(status()).toBe("succeeded publish");
  expect(save.mock.calls).toEqual([
    ["Notes", { action: "draft", notify: false }],
    ["Notes", { action: "publish", notify: true }],
  ]);
});

it("shows which button's submission was invalid or rejected, and the errors on the field", async () => {
  render(<Post />);
  type("");
  await press("Publish");
  expect([status(), errors()]).toEqual(["invalid publish", "Required"]);
  expect(save).not.toHaveBeenCalled();

  save.mockReturnValueOnce("Taken");
  type("Lab");
  await press("Publish");
  expect([status(), errors()]).toEqual(["rejected publish", "Taken"]);
  await press("Save");
  expect([status(), errors()]).toEqual(["succeeded draft", ""]);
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
    const form = useForm(note);
    const { handleSubmit, submitProps } = useWebSubmit(form);
    const { errors: shown } = useFieldState(form.field("title"));
    return (
      <form onSubmit={handleSubmit}>
        <p data-testid="errors">{shown.map(({ message }) => message).join()}</p>
        <button {...submitProps()}>Save</button>
        <output>{useSubmitStatus(form).status}</output>
      </form>
    );
  }
  save.mockReturnValueOnce("Taken");
  render(<Note />);
  await press("Save");
  expect([status(), errors()]).toEqual(["rejected", "Taken"]);
  expect(save.mock.calls).toEqual([["Notes", undefined]]);
});
