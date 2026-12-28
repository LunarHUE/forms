import { type AnyFieldApi, revalidateLogic, useForm } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { createInvoice, formatCents, lineCents, parseCents, parseQuantity } from "../../shared/server";

const newLine = { description: "", quantity: "1", price: "" };

const required = (message: string) => ({ value }: { value: string }) => (value.trim() ? undefined : message);
const validQuantity = ({ value }: { value: string }) =>
  Number.isNaN(parseQuantity(value)) ? "Enter a whole number from 1 to 9999" : undefined;
const validPrice = ({ value }: { value: string }) =>
  Number.isNaN(parseCents(value)) ? "Enter a price up to 999999.99" : undefined;

interface TextFieldProps {
  readonly field: AnyFieldApi;
  readonly label: string;
  readonly inputMode?: "numeric" | "decimal";
}

function TextField({ field, label, inputMode }: TextFieldProps) {
  const error = field.state.meta.errors[0];
  const errorId = `${field.name}-error`;
  return (
    <div>
      <label htmlFor={field.name}>{label}</label>
      <input
        id={field.name}
        name={field.name}
        inputMode={inputMode}
        required
        value={field.state.value}
        onChange={(event) => field.handleChange(event.target.value)}
        aria-invalid={!!error}
        aria-describedby={error && errorId}
      />
      {error && <p id={errorId} role="alert">{error}</p>}
    </div>
  );
}

export default function App() {
  const [confirmation, setConfirmation] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const form = useForm({
    defaultValues: { customer: "", lines: [newLine] },
    // Runs onDynamic on the first submit, then on every change.
    validationLogic: revalidateLogic(),
    onSubmit: async ({ value: { customer, lines } }) => {
      setConfirmation(
        await createInvoice({
          customer,
          lines: lines.map((line) => ({
            description: line.description,
            quantity: parseQuantity(line.quantity),
            unitCents: parseCents(line.price),
          })),
        }),
      );
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      <form.Field name="customer" validators={{ onDynamic: required("Enter a customer") }}>
        {(field) => <TextField field={field} label="Customer" />}
      </form.Field>
      <form.Field
        name="lines"
        mode="array"
        validators={{ onDynamic: ({ value }) => (value.length > 0 ? undefined : "Add at least one line") }}
      >
        {(lines) => (
          <>
            <ol>
              {lines.state.value.map((_, index) => (
                <li key={index}>
                  <fieldset>
                    <legend>Line {index + 1}</legend>
                    <form.Field
                      name={`lines[${index}].description`}
                      validators={{ onDynamic: required("Enter a description") }}
                    >
                      {(field) => <TextField field={field} label="Description" />}
                    </form.Field>
                    <form.Field name={`lines[${index}].quantity`} validators={{ onDynamic: validQuantity }}>
                      {(field) => <TextField field={field} label="Quantity" inputMode="numeric" />}
                    </form.Field>
                    <form.Field name={`lines[${index}].price`} validators={{ onDynamic: validPrice }}>
                      {(field) => <TextField field={field} label="Unit price" inputMode="decimal" />}
                    </form.Field>
                    <form.Subscribe selector={({ values }) => lineCents(values.lines[index] ?? newLine)}>
                      {(cents) => <p>Line total: {formatCents(cents)}</p>}
                    </form.Subscribe>
                    <button
                      type="button"
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() => {
                        lines.removeValue(index);
                        addButton.current?.focus();
                      }}
                    >
                      Remove
                    </button>
                  </fieldset>
                </li>
              ))}
            </ol>
            {lines.state.meta.errors[0] && <p role="alert">{lines.state.meta.errors[0]}</p>}
            <button ref={addButton} type="button" onClick={() => lines.pushValue(newLine)}>Add line</button>
          </>
        )}
      </form.Field>
      <form.Subscribe selector={({ values }) => values.lines.reduce((sum, line) => sum + lineCents(line), 0)}>
        {(cents) => <p className="total">Total: {formatCents(cents)}</p>}
      </form.Subscribe>
      <form.Subscribe selector={(state) => [state.isSubmitting, state.isSubmitSuccessful]}>
        {([isSubmitting, isSubmitSuccessful]) => (
          <>
            <button type="submit" disabled={isSubmitting}>Create invoice</button>
            <p role="status">{isSubmitSuccessful && confirmation}</p>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
