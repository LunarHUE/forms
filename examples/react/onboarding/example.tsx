import { Subscribe, useForm, useSelector, useSubmitStatus } from "@lunarhue/forms-react";
import { useEffect, useRef, useState } from "react";
import { TextField, UsageField } from "./fields.js";
import { onboarding } from "./form.js";
import { type Step, stepFields, steps, titles } from "./steps.js";

export function Example() {
  const form = useForm(onboarding);
  const hasErrors = useSelector(form, (state) => Object.keys(state.errors).length > 0);
  const submission = useSubmitStatus(form);
  const [step, setStep] = useState<Step>("profile");
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Announces the new step, but leaves the focus alone on the first render.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step]);

  const goTo = (next: Step) => {
    moved.current = true;
    setStep(next);
  };

  const advance = async () => {
    if (step === "review") {
      const result = await form.submit();
      if (result.status === "invalid" || result.status === "rejected") {
        const { errors } = form.get();
        const first = steps.find((name) => name !== "review" && stepFields(name).some((key) => errors[key]?.length));
        if (first) goTo(first);
      }
      return;
    }
    const result = await form.validate(stepFields(step));
    if (result.status === "valid") goTo(step === "profile" ? "workspace" : "review");
  };

  if (submission.status === "succeeded") return <p role="status">{submission.result.title} is ready.</p>;

  const submitting = submission.status === "submitting";
  return (
    <form
      aria-label="Onboarding"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void advance();
      }}
    >
      <h2 ref={heading} tabIndex={-1}>Step {steps.indexOf(step) + 1} of {steps.length}: {titles[step]}</h2>

      {step === "profile" && (
        <>
          <form.Field name="name">{(field) => <TextField field={field} label="Name" autoComplete="name" />}</form.Field>
          <form.Field name="email">{(field) => <TextField field={field} label="Work email" type="email" autoComplete="email" />}</form.Field>
        </>
      )}

      {step === "workspace" && (
        <>
          <form.Field name="usage">{(field) => <UsageField value={field.value} onChange={(usage) => field.setValue(usage)} />}</form.Field>
          <Subscribe source={form} select={(state) => state.values.usage === "team"}>
            {(team) => team && (
              <>
                <form.Field name="teamName">{(field) => <TextField field={field} label="Team name" autoComplete="organization" />}</form.Field>
                <form.Field name="teamSize">{(field) => <TextField field={field} label="Team size" inputMode="numeric" />}</form.Field>
              </>
            )}
          </Subscribe>
        </>
      )}

      {step === "review" && (
        <Subscribe source={form} select={(state) => state.values}>
          {(values) => (
            <dl>
              <dt>Name</dt>
              <dd>{values.name}</dd>
              <dt>Work email</dt>
              <dd>{values.email}</dd>
              <dt>Workspace</dt>
              <dd>{values.usage === "team" ? `${values.teamName}, ${values.teamSize} people` : "Just me"}</dd>
            </dl>
          )}
        </Subscribe>
      )}

      {step !== "profile" && (
        <button type="button" disabled={submitting} onClick={() => goTo(step === "review" ? "workspace" : "profile")}>Back</button>
      )}
      <button type="submit" disabled={submitting}>{step === "review" ? "Create workspace" : "Continue"}</button>
      <p role="status">
        {submitting && "Creating your workspace…"}
        {hasErrors && (submission.status === "invalid" || submission.status === "rejected") && "Check your answers before continuing."}
      </p>
      {submission.status === "failed" && <p role="alert">Couldn't create your workspace. Try again.</p>}
    </form>
  );
}
