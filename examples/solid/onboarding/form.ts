import {
  define,
  field,
  fieldTiming,
  pipe,
  submitWhen,
  validate,
  validateWhen,
  withFields,
  withTimedValidation,
} from "@lunarhue/forms-solid";

export type Usage = "personal" | "team";

interface Workspace {
  readonly name: string;
  readonly email: string;
  readonly usage: Usage;
  readonly teamName?: string;
  readonly teamSize?: string;
}

// Stands in for a request to your API.
async function createWorkspace({ name, teamName }: Workspace): Promise<{ readonly title: string }> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { title: teamName ?? `${name}'s workspace` };
}

const required = (message: string) => validate((value: string) => (value.trim() ? undefined : { message }));
const email = validate((value: string) => (/^\S+@\S+$/.test(value) ? undefined : { message: "Enter a valid email" }));
const atLeastTwo = validate((value: string) =>
  Number.isInteger(Number(value)) && Number(value) >= 2 ? undefined : { message: "Enter a whole number of 2 or more" },
);
const forTeam = (_value: string, { usage }: { usage: Usage }) => usage === "team";

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming()));

export const onboarding = defineForm({
  fields: {
    name: field("", required("Enter your name")),
    email: field("", email),
    usage: field<Usage>("personal"),
    // Checked and submitted only for a team. The form keeps what was typed either way.
    teamName: field("", submitWhen(["usage"], forTeam), validateWhen(["usage"], forTeam), required("Name your team")),
    teamSize: field("", submitWhen(["usage"], forTeam), validateWhen(["usage"], forTeam), atLeastTwo),
  },
  onSubmit: (values) => createWorkspace(values),
});
