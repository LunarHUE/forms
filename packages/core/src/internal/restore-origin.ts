/**
 * The origin of a journal transaction that brings back a saved draft. The
 * feature that restores passes it to `runAs`, and one that records edits
 * compares with it. So neither imports the other or needs it on the form.
 */
export const restoreOrigin: object = /* @__PURE__ */ Object.freeze({});
