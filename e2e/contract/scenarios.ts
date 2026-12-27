import { rowsScenario } from "./scenarios/rows.js";
import { standaloneScenario } from "./scenarios/standalone.js";

/** Every scenario, in the order the index lists them. */
export const scenarios = [standaloneScenario, rowsScenario] as const;

export type ScenarioId = (typeof scenarios)[number]["id"];

/** One page component per scenario. An app that leaves one out, or adds one, fails to compile. */
export type Pages<C> = { readonly [K in ScenarioId]: C };

/** The scenario whose route is `path`. */
export const scenarioAt = (path: string): (typeof scenarios)[number] | undefined =>
  scenarios.find((entry) => entry.route === path);
