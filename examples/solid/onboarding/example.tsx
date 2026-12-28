import { createForm, createSelection } from "@lunarhue/forms-solid";
import { createSignal, flush, Match, Show, Switch } from "solid-js";
import { TextField, UsageField } from "./fields.js";
import { onboarding } from "./form.js";
import { type Step, stepFields, steps, titles } from "./steps.js";

export function Example() {
  const form = createForm(onboarding);
  const hasErrors = createSelection(form, (state) => Object.keys(state.errors).length > 0);
  const values = createSelection(form, (state) => state.values);
  const team = createSelection(form, (state) => state.values.usage === "team");
  const [step, setStep] = createSignal<Step>("profile");
  let heading: HTMLHeadingElement | undefined;

  const goTo = (next: Step) => {
    setStep(next);
    // Puts the new title in the DOM before the focus announces it.
    flush();
    heading?.focus();
  };

  const advance = async () => {
    const current = step();
    if (current === "review") {
      const result = await form.submit();
      if (result.status === "invalid" || result.status === "rejected") {
        const { errors } = form.get();
        const first = steps.find((name) => name !== "review" && stepFields(name).some((key) => errors[key]?.length));
        if (first) goTo(first);
      }
      return;
    }
    const result = await form.validate(stepFields(current));
    if (result.status === "valid") goTo(current === "profile" ? "workspace" : "review");
  };

  const submitting = () => form.status().status === "submitting";
  const created = () => {
    const submission = form.status();
    return submission.status === "succeeded" ? submission.result.title : undefined;
  };

  return (
    <Show when={created() === undefined} fallback={<p role="status">{created()} is ready.</p>}>
      <form
        aria-label="Onboarding"
        novalidate
        onSubmit={(event) => {
          event.preventDefault();
          void advance();
        }}
      >
        <h2 ref={(element) => { heading = element; }} tabindex={-1}>
          Step {steps.indexOf(step()) + 1} of {steps.length}: {titles[step()]}
        </h2>

        <Switch>
          <Match when={step() === "profile"}>
            <form.Field name="name">{(field) => <TextField field={field} label="Name" autocomplete="name" />}</form.Field>
            <form.Field name="email">{(field) => <TextField field={field} label="Work email" type="email" autocomplete="email" />}</form.Field>
          </Match>
          <Match when={step() === "workspace"}>
            <form.Field name="usage">{(field) => <UsageField value={field.value} onChange={(usage) => field.setValue(usage)} />}</form.Field>
            <Show when={team()}>
              <form.Field name="teamName">{(field) => <TextField field={field} label="Team name" autocomplete="organization" />}</form.Field>
              <form.Field name="teamSize">{(field) => <TextField field={field} label="Team size" inputmode="numeric" />}</form.Field>
            </Show>
          </Match>
          <Match when={step() === "review"}>
            <dl>
              <dt>Name</dt>
              <dd>{values().name}</dd>
              <dt>Work email</dt>
              <dd>{values().email}</dd>
              <dt>Workspace</dt>
              <dd>{team() ? `${values().teamName}, ${values().teamSize} people` : "Just me"}</dd>
            </dl>
          </Match>
        </Switch>

        <Show when={step() !== "profile"}>
          <button type="button" disabled={submitting()} onClick={() => goTo(step() === "review" ? "workspace" : "profile")}>Back</button>
        </Show>
        <button type="submit" disabled={submitting()}>{step() === "review" ? "Create workspace" : "Continue"}</button>
        <p role="status">
          {submitting() && "Creating your workspace…"}
          {hasErrors() && (form.status().status === "invalid" || form.status().status === "rejected") && "Check your answers before continuing."}
        </p>
        <Show when={form.status().status === "failed"}>
          <p role="alert">Couldn't create your workspace. Try again.</p>
        </Show>
      </form>
    </Show>
  );
}
