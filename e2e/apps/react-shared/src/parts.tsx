import {
  countRender,
  phoneMask,
  type ProbeSource,
  sharedPlugins,
  startProbe,
  startSourceProbe,
  statusText,
  type SubmitLabels,
  testIds,
} from "@lunarhue/forms-e2e/contract";
import {
  type AnyFormStore,
  checkboxProps,
  createForms,
  defineField,
  type FieldApi,
  type FormError,
  inputProps,
  numberProps,
  useField,
  useFormContext,
  useFormState,
} from "@lunarhue/forms-react";
import { useEffect, useRef, version } from "react";

/** True on React 18 and later, which have `useId`. */
const hasUseId = Number(version.split(".")[0]) >= 18;

/**
 * The `useForm` options that give a page's form its id. React before 18 has
 * no `useId`, so a form it renders on the server needs an `id` of its own, as
 * the adapter's docs say, and gets the scenario's. From 18 the form uses the
 * id `useId` generates, which the `generatedIds` spec checks.
 */
export const serverId = (id: string): { readonly id?: string } => (hasUseId ? {} : { id });

interface RendersProps {
  readonly id: string;
}

/**
 * A render counter. It has no memo, so it renders each time its parent does,
 * and its effect writes the new count after each commit. React never sees the
 * text, so showing it causes no render of its own.
 */
export function Renders({ id }: RendersProps) {
  const counter = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (counter.current) counter.current.textContent = String(countRender(id));
  });
  return <output ref={counter} data-testid={testIds.renders(id)} aria-hidden="true" />;
}

interface ProbeProps {
  readonly store: AnyFormStore;
  readonly sources?: Readonly<Record<string, ProbeSource>>;
}

/** The state probe, started once the page has hydrated. */
export function Probe({ store, sources }: ProbeProps) {
  const element = useRef<HTMLPreElement>(null);
  useEffect(() => (element.current ? startProbe(element.current, store, sources) : undefined), [store, sources]);
  return <pre ref={element} data-testid={testIds.probe} />;
}

interface SourceProbeProps {
  readonly source: ProbeSource;
}

/** The state probe of a form that has no store. */
export function SourceProbe({ source }: SourceProbeProps) {
  const element = useRef<HTMLPreElement>(null);
  useEffect(() => (element.current ? startSourceProbe(element.current, source) : undefined), [source]);
  return <pre ref={element} data-testid={testIds.probe} />;
}

interface ErrorListProps {
  readonly id?: string;
  readonly label?: string;
  readonly errors: readonly FormError[];
}

export function ErrorList({ id, label, errors }: ErrorListProps) {
  return (
    <ul className="errors" id={id} aria-label={label}>
      {errors.map((error) => (
        <li key={error.message}>{error.message}</li>
      ))}
    </ul>
  );
}

interface FieldProps<V> {
  readonly field: FieldApi<V>;
  readonly label: string;
}

// Text and checkbox fields take optional fields too, which start out undefined.
function TextField({ field, label }: FieldProps<string | undefined>) {
  return (
    <div className="field">
      <label htmlFor={field.id}>{label}</label>
      <input {...inputProps(field)} />
      <span className="checking" hidden={!field.validating}>
        Checking...
      </span>
      <ErrorList id={field.errorId} errors={field.shownErrors} />
      <Renders id={field.name} />
    </div>
  );
}

function NumberField({ field, label }: FieldProps<number>) {
  return (
    <div className="field">
      <label htmlFor={field.id}>{label}</label>
      <input {...numberProps(field)} />
      <ErrorList id={field.errorId} errors={field.shownErrors} />
      <Renders id={field.name} />
    </div>
  );
}

function Checkbox({ field, label }: FieldProps<boolean | undefined>) {
  return (
    <div className="field">
      <label>
        <input {...checkboxProps(field)} />
        {label}
      </label>
      <ErrorList id={field.errorId} errors={field.shownErrors} />
      <Renders id={field.name} />
    </div>
  );
}

/** A phone input. `PhoneField` below adds the mask that formats the digits the store holds. */
function PhoneInput({ field, label }: FieldProps<string>) {
  return (
    <div className="field">
      <label htmlFor={field.id}>{label}</label>
      <input {...inputProps(field, { type: "tel" })} />
      <ErrorList id={field.errorId} errors={field.shownErrors} />
      <Renders id={field.name} />
    </div>
  );
}

const PhoneField = defineField(PhoneInput, phoneMask);

/** The app's one `createForms`. Every page defines its form with it. */
export const forms = createForms({
  plugins: sharedPlugins,
  fields: { TextField, NumberField, Checkbox, PhoneField },
});

/** The submit button, busy and disabled while a submit runs. */
export function SubmitButton({ idle, busy }: SubmitLabels) {
  const form = useFormContext();
  const submitting = useFormState(form, (state) => state.submitting);
  return (
    <button type="submit" disabled={submitting}>
      {submitting ? busy : idle}
    </button>
  );
}

/** The result of the last submit. */
export function Status() {
  const form = useFormContext();
  const submission = useFormState(form, (state) => state.submission);
  return <p role="status">{statusText(submission)}</p>;
}

interface FormErrorsProps {
  readonly label: string;
}

/** Errors on the form as a whole, which core keeps on the root field. */
export function FormErrors({ label }: FormErrorsProps) {
  const form = useFormContext(forms);
  const errors = useField(form.root, (snapshot) => snapshot.shownErrors);
  return <ErrorList label={label} errors={errors} />;
}
