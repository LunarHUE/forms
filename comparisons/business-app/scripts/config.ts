/** The order in which the builds add pages. Build N includes the first N. */
export const PAGE_IDS = [
  "login",
  "account",
  "create-customer",
  "edit-customer",
  "product",
  "invoice",
  "quote",
  "company",
] as const;
export type PageId = (typeof PAGE_IDS)[number];

export interface Library {
  /** The folder under implementations/ and in the output. */
  readonly id: string;
  readonly name: string;
  /** The package whose version the metrics report. */
  readonly package: string;
  /** Every package that belongs to this library. No other build may load one. */
  readonly packages: RegExp;
}

export const LIBRARIES: readonly Library[] = [
  {
    id: "lunarhue",
    name: "LunarHUE Forms",
    package: "@lunarhue/forms-react",
    packages: /^@lunarhue\/forms-/,
  },
  {
    id: "tanstack",
    name: "TanStack Form",
    package: "@tanstack/react-form",
    packages: /^@tanstack\/(react-form|form-)/,
  },
  {
    id: "rhf",
    name: "React Hook Form",
    package: "react-hook-form",
    packages: /^(react-hook-form$|@hookform\/)/,
  },
];

/** The folders a build reads. Tests point these at a temporary app. */
export interface Project {
  readonly app: string;
  readonly implementations: string;
}
