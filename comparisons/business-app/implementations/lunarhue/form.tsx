import {
  type AnyMountedForm,
  handleSubmit,
  type RebaseConflict,
  type RebaseDecision,
  useSelector,
  useSubmitStatus,
} from "@lunarhue/forms-react";
import { type ReactNode, useEffect, useRef } from "react";
import { FormActions, FormError } from "../../app/components/form";

interface FormProps<Result> {
  readonly form: Pick<AnyMountedForm<[], Result>, "submit" | "status">;
  /** Gets what the form's `onSubmit` returned. */
  readonly onSaved: (result: Result) => void;
  readonly children: ReactNode;
}

/** The `<form>` element. A refused submit moves the focus to the first invalid control. */
export function Form<Result>({ form, onSaved, children }: FormProps<Result>) {
  const element = useRef<HTMLFormElement>(null);
  const submission = useSubmitStatus(form);

  // An effect, so that the controls already show their errors.
  useEffect(() => {
    if (submission.status !== "invalid" && submission.status !== "rejected") return;
    element.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [submission]);

  const submit = async () => {
    const settlement = await form.submit();
    if (settlement.status === "succeeded") onSaved(settlement.result);
  };

  return <form ref={element} className="form" noValidate onSubmit={handleSubmit({ submit })}>{children}</form>;
}

/** For `form.rebase` after a save. Takes what the server changed, and keeps what the user typed meanwhile. */
export const keepEdits = ({ dirty }: RebaseConflict): RebaseDecision => (dirty ? "keep" : "take");

interface SubmitActionsProps {
  readonly form: Pick<AnyMountedForm, "status">;
  readonly submitLabel: string;
}

/** The end of a form that creates something. */
export function SubmitActions({ form, submitLabel }: SubmitActionsProps) {
  const { status } = useSubmitStatus(form);
  return (
    <>
      <FormError message={status === "failed" ? "Something went wrong. Try again." : undefined} />
      <FormActions submitLabel={submitLabel} submitting={status === "submitting"} />
    </>
  );
}

interface EditActionsProps {
  readonly form: Pick<AnyMountedForm, "get" | "subscribe" | "status" | "reset">;
}

/** The end of a form that edits a saved record. */
export function EditActions({ form }: EditActionsProps) {
  const { status } = useSubmitStatus(form);
  const dirty = useSelector(form, (state) => Object.keys(state.dirty).length > 0);
  return (
    <>
      <FormError message={status === "failed" ? "Your changes weren't saved. Try again." : undefined} />
      <FormActions submitLabel="Save changes" submitting={status === "submitting"} dirty={dirty} onReset={() => form.reset()} />
    </>
  );
}
