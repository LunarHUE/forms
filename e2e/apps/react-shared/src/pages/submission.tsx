import { define, field, pipe, useFieldState, useForm, useSubmitStatus, useWebSubmit, validate, withFields, withIntent, withValidation } from "@lunarhue/forms-react";
import { SourceProbe } from "../source-probe.js";

const post = pipe(define, withFields, withValidation, withIntent<{ action: "draft" | "publish" }>())({
  fields: { title: field("", validate((value: string) => value ? undefined : { message: "Title required" })) },
  onSubmit: ({ title }, { intent }) => `${intent.action} ${title}`,
});

export function SubmissionPage() {
  const form = useForm(post);
  const { handleSubmit, submitProps } = useWebSubmit(form, { fallback: { action: "draft" } });
  const title = form.field("title");
  const state = useFieldState(title);
  const status = useSubmitStatus(form);
  return (
    <>
      <form onSubmit={handleSubmit}>
        <label>Title<input value={state.value} onChange={(event) => title.setValue(event.currentTarget.value)} /></label>
        <span role="alert">{state.errors[0]?.message}</span>
        <button {...submitProps({ action: "draft" })}>Save draft</button>
        <button {...submitProps({ action: "publish" })}>Publish</button>
        <output>{status.status === "succeeded" ? status.result : status.status}</output>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
