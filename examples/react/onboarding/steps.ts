export type Step = "profile" | "workspace" | "review";

export const steps: readonly Step[] = ["profile", "workspace", "review"];

export const titles: Readonly<Record<Step, string>> = {
  profile: "Your profile",
  workspace: "Your workspace",
  review: "Review",
};

type FieldName = "name" | "email" | "teamName" | "teamSize" | "usage";

/** The fields that have to be valid before leaving a step. */
export const stepFields: Readonly<Record<Exclude<Step, "review">, readonly FieldName[]>> = {
  profile: ["name", "email"],
  workspace: ["usage", "teamName", "teamSize"],
};
