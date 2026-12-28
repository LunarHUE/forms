import { standaloneScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { define, type StateHandle, useFieldState, useForm, useTextRef } from "@lunarhue/forms-react";
import { SourceProbe } from "../source-probe.js";

const contact = define(scenario.definition);
const { labels } = scenario;

interface TextProps {
  readonly handle: StateHandle<string>;
  readonly label: string;
}

function Text({ handle, label }: TextProps) {
  const { value } = useFieldState(handle);
  return (
    <div className="field">
      <label>
        {label}
        <input
          ref={useTextRef(handle)}
          type="text"
          name={handle.key}
          value={value}
          onChange={(event) => handle.setValue(event.target.value)}
        />
      </label>
      <p data-testid={scenario.shown(handle.key)}>{value}</p>
    </div>
  );
}

export function StandalonePage() {
  const form = useForm(contact);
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
