import type { InputOf } from "@lunarhue/forms-solid";
import type { onboarding } from "./form.js";

export type Step = "profile" | "workspace" | "review";

export const steps: readonly Step[] = ["profile", "workspace", "review"];

export const titles: Readonly<Record<Step, string>> = {
  profile: "Your profile",
  workspace: "Your workspace",
  review: "Review",
};

type FieldName = keyof InputOf<typeof onboarding>;
type EntryStep = Exclude<Step, "review">;

// Adding a field requires choosing the step that owns it.
const owner: Record<FieldName, EntryStep> = {
  name: "profile",
  email: "profile",
  usage: "workspace",
  teamName: "workspace",
  teamSize: "workspace",
};

export function stepFields(step: EntryStep) {
  return Object.keys(owner).filter((name): name is FieldName => isField(name) && owner[name] === step);
}

function isField(name: string): name is FieldName {
  return Object.hasOwn(owner, name);
}
