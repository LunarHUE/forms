import { Field, FieldArray, Form, getInput, insert, remove, useForm } from "@formisch/react";
import { type ComponentProps, useRef, useState } from "react";
import * as v from "valibot";
import { createInvoice, formatCents, lineCents, parseCents, parseQuantity } from "../../shared/server";

const newLine = { description: "", quantity: "1", price: "" };

const required = (message: string) => v.pipe(v.string(), v.check((value) => !!value.trim(), message));

const schema = v.object({
  customer: required("Enter a customer"),
  lines: v.pipe(
    v.array(
      v.object({
        description: required("Enter a description"),
        quantity: v.pipe(
          v.string(),
          v.transform(parseQuantity),
          v.number("Enter a whole number from 1 to 9999"),
        ),
        price: v.pipe(v.string(), v.transform(parseCents), v.number("Enter a price up to 999999.99")),
      }),
    ),
    v.nonEmpty("Add at least one line"),
  ),
});

interface TextFieldProps extends ComponentProps<"input"> {
  readonly name: string;
  readonly label: string;
  readonly errors: readonly string[] | null;
}

function TextField({ label, errors, ...props }: TextFieldProps) {
  const { name } = props;
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <input
        {...props}
        id={name}
        required
        aria-invalid={!!errors}
        aria-describedby={errors ? `${name}-error` : undefined}
      />
      {errors && <p id={`${name}-error`} role="alert">{errors[0]}</p>}
    </div>
  );
}

export default function App() {
  const form = useForm({ schema, initialInput: { customer: "", lines: [newLine] } });
  const [confirmation, setConfirmation] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const totals = getInput(form, { path: ["lines"] }).map(({ quantity = "", price = "" }) =>
    lineCents({ quantity, price }),
  );

  const onSubmit = async ({ customer, lines }: v.InferOutput<typeof schema>) => {
    setConfirmation(
      await createInvoice({
        customer,
        lines: lines.map(({ description, quantity, price }) => ({ description, quantity, unitCents: price })),
      }),
    );
  };

  return (
    // onSubmit runs only for valid input, so the old confirmation is cleared before it.
    <Form of={form} onSubmitCapture={() => setConfirmation("")} onSubmit={onSubmit}>
      <Field of={form} path={["customer"]}>
        {(field) => <TextField {...field.props} value={field.input} errors={field.errors} label="Customer" />}
      </Field>
      <FieldArray of={form} path={["lines"]}>
        {(lines) => (
          <>
            <ol>
              {lines.items.map((id, index) => (
                <li key={id}>
                  <fieldset>
                    <legend>Line {index + 1}</legend>
                    <Field of={form} path={["lines", index, "description"]}>
                      {(field) => (
                        <TextField {...field.props} value={field.input} errors={field.errors} label="Description" />
                      )}
                    </Field>
                    <Field of={form} path={["lines", index, "quantity"]}>
                      {(field) => (
                        <TextField
                          {...field.props}
                          value={field.input}
                          errors={field.errors}
                          label="Quantity"
                          inputMode="numeric"
                        />
                      )}
                    </Field>
                    <Field of={form} path={["lines", index, "price"]}>
                      {(field) => (
                        <TextField
                          {...field.props}
                          value={field.input}
                          errors={field.errors}
                          label="Unit price"
                          inputMode="decimal"
                        />
                      )}
                    </Field>
                    <p>Line total: {formatCents(totals[index] ?? 0)}</p>
                    <button
                      type="button"
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() => {
                        remove(form, { path: ["lines"], at: index });
                        addButton.current?.focus();
                      }}
                    >
                      Remove
                    </button>
                  </fieldset>
                </li>
              ))}
            </ol>
            {lines.errors && <p role="alert">{lines.errors[0]}</p>}
            <button
              ref={addButton}
              type="button"
              onClick={() => insert(form, { path: ["lines"], initialInput: newLine })}
            >
              Add line
            </button>
          </>
        )}
      </FieldArray>
      <p className="total">Total: {formatCents(totals.reduce((sum, cents) => sum + cents, 0))}</p>
      <button type="submit" disabled={form.isSubmitting}>Create invoice</button>
      <p role="status">{!form.isSubmitting && confirmation}</p>
    </Form>
  );
}
