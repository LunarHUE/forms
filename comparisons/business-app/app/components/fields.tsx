import { type ComponentProps, type ReactNode, useId } from "react";

export interface Option {
  readonly value: string;
  readonly label: string;
}

interface FieldProps {
  readonly label: string;
  /** The message to show. The control is invalid while there is one. */
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  /** Says so in the label. Other fields are marked as required. */
  readonly optional?: boolean | undefined;
  /** Spans both columns of a section. */
  readonly wide?: boolean | undefined;
}

/** The ids and ARIA attributes that tie a control to its hint and error. */
function useField(id: string | undefined, { error, hint }: Pick<FieldProps, "error" | "hint">) {
  const generated = useId();
  const control = id ?? generated;
  const hintId = `${control}-hint`;
  const errorId = `${control}-error`;
  return {
    hintId,
    errorId,
    aria: {
      id: control,
      "aria-invalid": error ? true : undefined,
      "aria-describedby": [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined,
    },
  };
}

interface MessagesProps extends Pick<FieldProps, "error" | "hint"> {
  readonly hintId: string;
  readonly errorId: string;
}

const Messages = ({ hint, hintId, error, errorId }: MessagesProps) => (
  <>
    {hint && <p id={hintId} className="hint">{hint}</p>}
    {error && <p id={errorId} className="error">{error}</p>}
  </>
);

interface FrameProps extends FieldProps {
  readonly field: ReturnType<typeof useField>;
  readonly children: ReactNode;
}

const Frame = ({ field: { aria, hintId, errorId }, label, error, hint, optional, wide, children }: FrameProps) => (
  <div className="field" data-wide={wide || undefined}>
    <label htmlFor={aria.id}>
      {label}
      {optional && <span className="muted"> (optional)</span>}
    </label>
    {children}
    <Messages hint={hint} hintId={hintId} error={error} errorId={errorId} />
  </div>
);

export interface TextFieldProps extends ComponentProps<"input">, FieldProps {
  /** Shown inside the box, before the text. */
  readonly prefix?: string;
}

/** Takes any input props, `ref` included. It sets the ARIA attributes itself. */
export function TextField({ id, label, error, hint, optional, wide, prefix, ...props }: TextFieldProps) {
  const field = useField(id, { error, hint });
  return (
    <Frame {...{ field, label, error, hint, optional, wide }}>
      <span className="control" data-prefix={prefix}>
        <input {...props} {...field.aria} required={!optional} />
      </span>
    </Frame>
  );
}

/** Text that holds an amount in dollars. */
export const MoneyField = (props: Omit<TextFieldProps, "prefix" | "type" | "inputMode">) => (
  <TextField autoComplete="off" {...props} inputMode="decimal" prefix="$" />
);

export interface TextAreaFieldProps extends ComponentProps<"textarea">, FieldProps {}

export function TextAreaField({ id, label, error, hint, optional, wide, ...props }: TextAreaFieldProps) {
  const field = useField(id, { error, hint });
  return (
    <Frame {...{ field, label, error, hint, optional, wide }}>
      <textarea rows={3} {...props} {...field.aria} required={!optional} />
    </Frame>
  );
}

export interface SelectFieldProps extends Omit<ComponentProps<"select">, "children">, FieldProps {
  readonly options: readonly Option[];
  /** Adds an option with an empty value. */
  readonly placeholder?: string;
}

export function SelectField({
  id, label, error, hint, optional, wide, options, placeholder, ...props
}: SelectFieldProps) {
  const field = useField(id, { error, hint });
  return (
    <Frame {...{ field, label, error, hint, optional, wide }}>
      <select {...props} {...field.aria} required={!optional}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
      </select>
    </Frame>
  );
}

export interface CheckboxFieldProps extends Omit<ComponentProps<"input">, "type">, Pick<FieldProps, "label" | "error" | "hint"> {}

export function CheckboxField({ id, label, error, hint, ...props }: CheckboxFieldProps) {
  const { aria, hintId, errorId } = useField(id, { error, hint });
  return (
    <div className="checkbox" data-wide>
      <input {...props} {...aria} type="checkbox" />
      <div>
        <label htmlFor={aria.id}>{label}</label>
        <Messages hint={hint} hintId={hintId} error={error} errorId={errorId} />
      </div>
    </div>
  );
}
