import { define, field, pipe, createFieldState, createForm, createWebSubmit, validate, withFields, withIntent, withValidation } from "@lunarhue/forms-solid";
import { SourceProbe } from "../source-probe.js";

const post = pipe(define, withFields, withValidation, withIntent<{ action: "draft" | "publish" }>())({
  fields: { title: field("", validate((value: string) => value ? undefined : { message: "Title required" })) },
  onSubmit: ({ title }, { intent }) => `${intent.action} ${title}`,
});

export function SubmissionPage() {
  const form = createForm(post);
  const { handleSubmit, submitProps } = createWebSubmit(form, { fallback: { action: "draft" } });
  const title = form.field("title");
  const state = createFieldState(title);
  const result = () => {
    const status = form.status();
    return status.status === "succeeded" ? status.result : status.status;
  };
  return (
    <>
      <form onSubmit={handleSubmit}>
        <label>Title<input value={state().value} onInput={(event) => title.setValue(event.currentTarget.value)} /></label>
        <span role="alert">{state().errors[0]?.message}</span>
        <button {...submitProps({ action: "draft" })}>Save draft</button>
        <button {...submitProps({ action: "publish" })}>Publish</button>
        <output>{result()}</output>
      </form>
      <SourceProbe source={form} />
    </>
  );
}
