// Literal unions, so select fields check their options against the field's type.
export type Plan = "free" | "team" | "business";
export type Language = "en" | "fr" | "de";

export const plans: readonly Plan[] = ["free", "team", "business"];
export const languages: readonly Language[] = ["en", "fr", "de"];
