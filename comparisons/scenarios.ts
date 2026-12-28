/** Each scenario is a folder here, a docs page at comparisons/{id} and a build in public/comparisons/{id}. */
export const SCENARIOS = {
  login: "Login",
  registration: "Registration",
  "account-settings": "Account settings",
  invoice: "Invoice",
  search: "Search and filters",
} as const;

export type Scenario = keyof typeof SCENARIOS;

/** Scenarios that also have get/{readers,plain}/server.ts, behind a GET form without React. */
export const hasGetForm = (scenario: Scenario) => scenario === "search";
