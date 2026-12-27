import {
  define,
  each,
  field,
  fieldTiming,
  pipe,
  validate,
  validateRows,
  withFields,
  withRows,
  withTimedValidation,
} from "@lunarhue/forms-react";

export type Role = "admin" | "editor" | "viewer";

interface Member {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
}

// Stands in for a request to your API.
async function saveTeam(members: readonly Member[]): Promise<number> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return members.length;
}

const required = validate((value: string) => (value.trim() ? undefined : { message: "Enter a name" }));
const email = validate((value: string) => (/^\S+@\S+$/.test(value) ? undefined : { message: "Enter a valid email" }));

const hasAdmin = validate((members: { role: Role }[]) =>
  members.some(({ role }) => role === "admin") ? undefined : { message: "A team needs at least one admin" },
);

const uniqueEmails = validateRows<{ email: string }>((members) => {
  const emails = members.map((member) => member.email.trim().toLowerCase());
  return members.flatMap((_member, index) =>
    emails[index] && emails.indexOf(emails[index]) !== index
      ? [{ message: "This email is already on the team", path: [index, "email"] }]
      : [],
  );
});

export const members = field(
  each(
    { id: field(""), name: field("", required), email: field("", email), role: field<Role>("viewer") },
    { keyOf: (member) => member.id },
  ),
  hasAdmin,
  uniqueEmails,
);

// The first submit checks the rows. After that, every edit does.
const defineForm = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "submit" })));

export const team = defineForm({
  fields: { members },
  defaultValues: {
    members: [
      { id: "ada", name: "Ada Lovelace", email: "ada@example.com", role: "admin" },
      { id: "grace", name: "Grace Hopper", email: "grace@example.com", role: "editor" },
    ],
  },
  onSubmit: (values) => saveTeam(values.members),
});
