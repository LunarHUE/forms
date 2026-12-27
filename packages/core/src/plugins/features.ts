// Features for forms from the standalone `define`: steps that go on a
// definition. The 0.2 plugins `bind`, `history`, `persist` and `rebase` keep
// their names in this entry.

export { withFeatures, withHistory, withPersist, withRebase, withStore, withStoreRebase } from "../define/feature-steps.js";

// What the steps take and return. A declaration tsc writes for a consumer's
// definitions and forms names these. The two of a store have other names in
// here than inside, since 0.2 has a `BindOptions`.
export type { HistoryStep, PerForm, PersistStep, StoreRebaseStep, StoreStep } from "../define/feature-steps.js";
export type { CheckFeature, FeaturedDefinition, FormFrom, MountableDefinition } from "../define/with-feature.js";
export type { BindOptions as StoreBinding, BindPatch as StorePatch } from "../features/bind.js";
export type { FeatureError } from "../features/feature.js";
export type { History, HistoryStatus } from "../features/history.js";
export type { Rebase as FormRebase, RebaseResult as FormRebaseResult } from "../features/rebase.js";
export type { RebaseConflict, RebaseDecision } from "../features/rebase-plan.js";
