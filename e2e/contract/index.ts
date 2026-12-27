// The contract every app renders and every spec reads. Nothing here knows a
// framework: apps import it to render the same forms, specs import it to
// find them.
export { type Framework, frameworkNamed, frameworks } from "./frameworks.js";
export {
  appElementId,
  clientEntry,
  hydrateLaterEvent,
  hydrateRoots,
  hydrateTogether,
  indexTitle,
  laterElementId,
  laterParam,
  type RenderedPage,
  type RenderPage,
  statusFor,
  testIds,
} from "./page.js";
export { type ProbeSource, startSourceProbe } from "./probe.js";
export { type ServerView } from "./scenario.js";
export { type Pages, type ScenarioId, scenarioAt, scenarios } from "./scenarios.js";
export { maskedScenario } from "./scenarios/masked.js";
export { rowsScenario, type StockLine, type StockTag } from "./scenarios/rows.js";
export { standaloneScenario } from "./scenarios/standalone.js";
