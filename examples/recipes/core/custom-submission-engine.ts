// Decide what `submit` does while a save is pending. This engine waits for the
// pending save, then sends only the latest call, so saves never overlap.
// To abort the pending save instead, use the built-in `latestWins`.
import { createSubmissionEngine, field, pipe, withEngine, withFields, type SubmissionEngine } from "@lunarhue/forms-core";

const saveLatestNext: SubmissionEngine = (hooks) => {
  const inner = createSubmissionEngine(hooks);
  let calls = 0;
  let pending: Promise<unknown> | undefined;

  return {
    async submit(intent) {
      const call = ++calls;
      if (pending) await pending;
      // A newer submit or a cancel replaced this call while it waited.
      if (call !== calls) return { status: "cancelled", intent };
      const attempt = inner.submit(intent);
      pending = attempt;
      return attempt;
    },
    cancel() {
      calls++;
      inner.cancel();
    },
  };
};

const defineForm = pipe(withEngine(saveLatestNext), withFields);

export const settings = defineForm({
  fields: { displayName: field(""), newsletter: field(false) },
  onSubmit: async (values, { signal }) => {
    await fetch("/api/settings", { method: "PUT", body: JSON.stringify(values), signal });
  },
});
