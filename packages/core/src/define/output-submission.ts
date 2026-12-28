import type { ErrorOfEntries, RejectReport } from "../submission/place.js";
import type { CheckedRowErrors, RowErrorPlacement, SubmittedRowErrors } from "../submission/place-rows.js";
import type { SubmitContext } from "./definition.js";
import type { FieldsetError } from "./with-output.js";
import type { IntentContext, RejectKind, SubmissionContext } from "./with-submission.js";

/** The `reject` that also takes nested names. It has a name for the same reason as `Reject`. */
export interface RowReject<Input> {
  <Errors extends CheckedRowErrors<Errors, Input, FieldsetError> = SubmittedRowErrors<Input, FieldsetError>>(
    this: void,
    errors?: Errors,
  ): RejectReport<RowErrorPlacement<ErrorOfEntries<Errors, SubmittedRowErrors<Input, FieldsetError>, FieldsetError>>>;
}

/** What `onSubmit` gets besides the output in a form made with `withRowErrors`. */
export interface RowSubmissionContext<Input, Props, Intent> extends SubmitContext<Input, Props> {
  /** This attempt's arguments, as in `SubmissionContext`. */
  readonly intent: Intent;
  /**
   * `SubmissionContext`'s `reject`, which also takes dotted names such as
   * `"members.0.email"`. An index is the row's place in the submitted input.
   * The report's paths say where each field is now.
   */
  readonly reject: RowReject<Input>;
}

export type ContextFor<Nested extends RejectKind, Input, Props, Intent> = Nested extends true
  ? RowSubmissionContext<Input, Props, Intent>
  : Nested extends false
    ? SubmissionContext<Input, Props, Intent>
    : IntentContext<Input, Props, Intent>;
