import type { ReactNode } from "react";

interface SectionProps {
  readonly title: string;
  readonly children: ReactNode;
}

/** A titled group of fields in two columns. */
export const Section = ({ title, children }: SectionProps) => (
  <fieldset className="section">
    <legend>{title}</legend>
    <div className="fields">{children}</div>
  </fieldset>
);

/** An error about the whole form. Renders nothing without a message. */
export const FormError = ({ message }: { readonly message: string | undefined }) =>
  message ? <p role="alert" className="form-error">{message}</p> : null;

interface FormActionsProps {
  readonly submitLabel: string;
  readonly submitting: boolean;
  /** Pass both for a form that edits a saved record. Reset is off while the form is clean. */
  readonly dirty?: boolean;
  readonly onReset?: () => void;
}

export const FormActions = ({ submitLabel, submitting, dirty, onReset }: FormActionsProps) => (
  <div className="actions">
    <button type="submit" className="button primary" disabled={submitting}>
      {submitting ? "Saving…" : submitLabel}
    </button>
    {onReset && (
      <>
        <button type="button" className="button" disabled={submitting || !dirty} onClick={onReset}>Reset</button>
        <span className="muted">{dirty && "Unsaved changes"}</span>
      </>
    )}
  </div>
);
