import { type Connection, connection } from "../features/connection.js";
import { journal, type OriginJournal } from "../features/journal.js";
import type { FeaturePlan, NoFeatures } from "../features/plan.js";
import type { FeatureForm } from "./with-feature.js";

/** The plan of a form that `define` makes. */
export type Plan<Features extends object> = FeaturePlan<FeatureForm, Features>;

const has = (plan: Plan<object>, name: string) => plan.features.some((planned) => planned.name === name);

/** `plan` with a journal. Every step that needs one shares it. */
export function journaled<Features extends object>(plan: Plan<Features>): Plan<Features & { readonly journal: OriginJournal }> {
  // `has` tells what the plan's type doesn't.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (has(plan, "journal") ? plan : journal()(plan as Plan<NoFeatures>)) as Plan<Features & { readonly journal: OriginJournal }>;
}

/** `plan` with a journal and a connection. */
export function connected(plan: Plan<object>): Plan<{ readonly journal: OriginJournal; readonly connection: Connection }> {
  const next = journaled(plan);
  // As above.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (has(next, "connection") ? next : connection()(next)) as Plan<{ readonly journal: OriginJournal; readonly connection: Connection }>;
}
