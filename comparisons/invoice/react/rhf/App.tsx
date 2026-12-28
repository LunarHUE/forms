import { type ComponentProps, useRef, useState } from "react";
import { type Control, useFieldArray, useForm, useWatch } from "react-hook-form";
import { createInvoice, formatCents, lineCents, parseCents, parseQuantity } from "../../shared/server";

interface InvoiceValues {
  customer: string;
  lines: { description: string; quantity: string; price: string }[];
}

const newLine = { description: "", quantity: "1", price: "" };

const required = (message: string) => (value: string) => !!value.trim() || message;
const validQuantity = (value: string) => !Number.isNaN(parseQuantity(value)) || "Enter a whole number from 1 to 9999";
const validPrice = (value: string) => !Number.isNaN(parseCents(value)) || "Enter a price up to 999999.99";

interface TextFieldProps extends ComponentProps<"input"> {
  readonly name: string;
  readonly label: string;
  readonly error: string | undefined;
}

function TextField({ label, error, ...props }: TextFieldProps) {
  const { name } = props;
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <input {...props} id={name} required aria-invalid={!!error} aria-describedby={error && `${name}-error`} />
      {error && <p id={`${name}-error`} role="alert">{error}</p>}
    </div>
  );
}

function LineTotal({ control, index }: { readonly control: Control<InvoiceValues>; readonly index: number }) {
  const [quantity, price] = useWatch({ control, name: [`lines.${index}.quantity`, `lines.${index}.price`] });
  return <p>Line total: {formatCents(lineCents({ quantity, price }))}</p>;
}

function Total({ control }: { readonly control: Control<InvoiceValues> }) {
  const lines = useWatch({ control, name: "lines" });
  return <p className="total">Total: {formatCents(lines.reduce((sum, line) => sum + lineCents(line), 0))}</p>;
}

export default function App() {
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isSubmitSuccessful },
  } = useForm<InvoiceValues>({
    defaultValues: { customer: "", lines: [newLine] },
    // Leaves focus alone after a failed submit, as every version but Formisch does.
    shouldFocusError: false,
  });
  const { fields, append, remove } = useFieldArray({
    control,
    name: "lines",
    rules: { required: "Add at least one line" },
  });
  const [confirmation, setConfirmation] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);

  const onSubmit = async ({ customer, lines }: InvoiceValues) => {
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
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)}>
      <TextField
        {...register("customer", { validate: required("Enter a customer") })}
        label="Customer"
        error={errors.customer?.message}
      />
      <ol>
        {fields.map((line, index) => (
          <li key={line.id}>
            <fieldset>
              <legend>Line {index + 1}</legend>
              <TextField
                {...register(`lines.${index}.description`, { validate: required("Enter a description") })}
                label="Description"
                error={errors.lines?.[index]?.description?.message}
              />
              <TextField
                {...register(`lines.${index}.quantity`, { validate: validQuantity })}
                label="Quantity"
                inputMode="numeric"
                error={errors.lines?.[index]?.quantity?.message}
              />
              <TextField
                {...register(`lines.${index}.price`, { validate: validPrice })}
                label="Unit price"
                inputMode="decimal"
                error={errors.lines?.[index]?.price?.message}
              />
              <LineTotal control={control} index={index} />
              <button
                type="button"
                aria-label={`Remove line ${index + 1}`}
                onClick={() => {
                  remove(index);
                  addButton.current?.focus();
                }}
              >
                Remove
              </button>
            </fieldset>
          </li>
        ))}
      </ol>
      {errors.lines?.root && <p role="alert">{errors.lines.root.message}</p>}
      <button ref={addButton} type="button" onClick={() => append(newLine, { shouldFocus: false })}>Add line</button>
      <Total control={control} />
      <button type="submit" disabled={isSubmitting}>Create invoice</button>
      <p role="status">{isSubmitSuccessful && !isSubmitting && confirmation}</p>
    </form>
  );
}
