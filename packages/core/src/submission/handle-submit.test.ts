import { describe, expect, it, vi } from "vitest";
import { define } from "../define/define.js";
import { mountDefinition } from "../fixtures/mount.js";
import { handleSubmit, type SubmitTarget } from "./handle-submit.js";

type Intent = "draft" | "publish";

function setup() {
  const submit = vi.fn<(intent?: Intent) => Promise<unknown>>(async () => undefined);
  const form: SubmitTarget<[intent?: Intent]> = { submit };
  const preventDefault = vi.fn<() => void>();
  return { form, submit, preventDefault, target: {} };
}

describe("handleSubmit", () => {
  it("stops the native submit and submits with the given arguments", () => {
    const { form, submit, preventDefault, target } = setup();
    handleSubmit(form, "publish")({ target, currentTarget: target, preventDefault });
    expect(submit.mock.calls).toEqual([["publish"]]);
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it("passes nothing, not the event, without arguments", () => {
    const { form, submit, preventDefault, target } = setup();
    handleSubmit(form)({ target, currentTarget: target, submitter: {}, preventDefault });
    expect(submit.mock.calls).toEqual([[]]);
  });

  it("ignores a form that bubbles through a portal", () => {
    const { form, submit, preventDefault, target } = setup();
    handleSubmit(form)({ target: {}, currentTarget: target, preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("submits a form from define", async () => {
    const { form } = mountDefinition(define({ defaultValues: { title: "Post" }, onSubmit: ({ title }) => title }));
    const target = {};
    handleSubmit(form)({ target, currentTarget: target, preventDefault() {} });
    await vi.waitFor(() => { expect(form.status.get()).toMatchObject({ status: "succeeded", result: "Post" }); });
  });
});
