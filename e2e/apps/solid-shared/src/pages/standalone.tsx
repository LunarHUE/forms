import { standaloneScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { createFieldState, createForm, createTextRef, define, type StateHandle } from "@lunarhue/forms-solid";
import { SourceProbe } from "../source-probe.js";

const contact = define(scenario.definition);
const { labels } = scenario;

interface TextProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

function Text(props: TextProps) {
  // The page never gives an input another handle.
  const handle = props.handle;
  const state = createFieldState(handle);
  const ref = createTextRef(handle);
  return (
    <div class="field">
      <label>
        {props.label}
        <input
          ref={ref}
          type="text"
          name={handle.key}
          value={state().value}
          onInput={(event) => handle.setValue(event.currentTarget.value)}
        />
      </label>
      <p data-testid={scenario.shown(handle.key)}>{state().value}</p>
    </div>
  );
}

export function StandalonePage() {
  const form = createForm(contact);
  return (
    <>
      <form>
        <Text handle={form.field("name")} label={labels.name} />
        <Text handle={form.field("email")} label={labels.email} />
      </form>
      <SourceProbe source={form} />
    </>
  );
}
