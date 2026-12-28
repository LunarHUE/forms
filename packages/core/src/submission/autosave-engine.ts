import type { SubmissionEngine } from "./engine.js";
import { quietSaves } from "./quiet-saves.js";
import { slotOf } from "./watch.js";

/**
 * Wraps the engine of a form with `withAutosave`. As `quietSaves`, but a submit
 * is quiet when it is called through the `quietly` of the form's slot, so the
 * form needs no argument that tells an autosave from a click. A click during an
 * autosave waits for it and keeps its own arguments.
 */
export const autosaveEngine = (engine: SubmissionEngine): SubmissionEngine => (hooks) => {
  /** Whether the next submit is an autosave's. */
  let asked = false;
  /** Whether the submit that runs now is. */
  let quiet = false;
  const inner = quietSaves(engine, () => quiet, { queue: true })(hooks);
  const slot = hooks.key && slotOf(hooks.key);
  if (slot) {
    slot.quietly = (submit) => {
      asked = true;
      try {
        return submit();
      } finally {
        asked = false;
      }
    };
  }
  return {
    submit(intent) {
      // Put back afterwards, since a listener may submit while the engine starts another attempt.
      const before = quiet;
      quiet = asked;
      asked = false;
      try {
        return inner.submit(intent);
      } finally {
        quiet = before;
      }
    },
    cancel: () => { inner.cancel(); },
  };
};
