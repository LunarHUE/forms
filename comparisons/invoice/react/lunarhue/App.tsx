import {
  define,
  each,
  field,
  fieldTiming,
  type FormOf,
  handleSubmit,
  ownError,
  pipe,
  type Row,
  Subscribe,
  textProps,
  type TextFieldView,
  useFieldState,
  useForm,
  useRows,
  useSelector,
  useSubmitStatus,
  validate,
  withFields,
  withRows,
  withTimedValidation,
} from "@lunarhue/forms-react";
import { useRef } from "react";
import { createInvoice, formatCents, lineCents, parseCents, parseQuantity } from "../../shared/server";

const required = (message: string) => validate((value: string) => (value.trim() ? undefined : { message }));
const validQuantity = validate((value: string) =>
  Number.isNaN(parseQuantity(value)) ? { message: "Enter a whole number from 1 to 9999" } : undefined,
);
const validPrice = validate((value: string) =>
  Number.isNaN(parseCents(value)) ? { message: "Enter a price up to 999999.99" } : undefined,
);
const notEmpty = validate((lines: readonly unknown[]) =>
  lines.length > 0 ? undefined : { message: "Add at least one line" },
);

const defineForm = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "submit" })));

const invoice = defineForm({
  fields: {
    customer: field("", required("Enter a customer")),
    lines: field(
      each({
        description: field("", required("Enter a description")),
        quantity: field("1", validQuantity),
        price: field("", validPrice),
      }),
      notEmpty,
    ),
  },
  defaultValues: { lines: [{ description: "", quantity: "1", price: "" }] },
  onSubmit: ({ customer, lines }) =>
    createInvoice({
      customer,
      lines: lines.map((line) => ({
        description: line.description,
        quantity: parseQuantity(line.quantity),
        unitCents: parseCents(line.price),
      })),
    }),
});

interface TextFieldProps {
  readonly view: TextFieldView;
  readonly label: string;
  readonly inputMode?: "numeric" | "decimal";
}

function TextField({ view, label, inputMode }: TextFieldProps) {
  const error = view.errors[0];
  return (
    <div>
      <label htmlFor={view.id}>{label}</label>
      <input {...textProps(view)} inputMode={inputMode} required />
      {error && <p id={view.errorId} role="alert">{error.message}</p>}
    </div>
  );
}

interface LineTotalProps {
  readonly form: FormOf<typeof invoice>;
  readonly row: Row;
}

function LineTotal({ form, row }: LineTotalProps) {
  const lines = form.rows("lines");
  const { value: quantity } = useFieldState(lines.field(row, "quantity"));
  const { value: price } = useFieldState(lines.field(row, "price"));
  return <p>Line total: {formatCents(lineCents({ quantity, price }))}</p>;
}

interface LineProps extends LineTotalProps {
  readonly number: number;
  readonly onRemove: () => void;
}

function Line({ form, row, number, onRemove }: LineProps) {
  const lines = form.rows("lines");
  return (
    <li>
      <fieldset>
        <legend>Line {number}</legend>
        <form.Field field={lines.field(row, "description")}>
          {(view) => <TextField view={view} label="Description" />}
        </form.Field>
        <form.Field field={lines.field(row, "quantity")}>
          {(view) => <TextField view={view} label="Quantity" inputMode="numeric" />}
        </form.Field>
        <form.Field field={lines.field(row, "price")}>
          {(view) => <TextField view={view} label="Unit price" inputMode="decimal" />}
        </form.Field>
        <LineTotal form={form} row={row} />
        <button type="button" aria-label={`Remove line ${number}`} onClick={onRemove}>Remove</button>
      </fieldset>
    </li>
  );
}

export default function App() {
  const form = useForm(invoice);
  const lines = form.rows("lines");
  const rows = useRows(lines);
  const list = form.field("lines");
  // Leaves out the errors of the rows, which their own fields show.
  const linesError = useSelector(list, ownError(list))?.message;
  const submission = useSubmitStatus(form);
  const addButton = useRef<HTMLButtonElement>(null);

  return (
    <form noValidate onSubmit={handleSubmit(form)}>
      <form.Field name="customer">{(view) => <TextField view={view} label="Customer" />}</form.Field>
      <ol>
        {rows.map((row, index) => (
          <Line
            key={row.id}
            form={form}
            row={row}
            number={index + 1}
            onRemove={() => {
              lines.remove(row);
              addButton.current?.focus();
            }}
          />
        ))}
      </ol>
      {linesError && <p role="alert">{linesError}</p>}
      <button ref={addButton} type="button" onClick={() => lines.append()}>Add line</button>
      <Subscribe source={form} select={({ values }) => values.lines.reduce((sum, line) => sum + lineCents(line), 0)}>
        {(cents) => <p className="total">Total: {formatCents(cents)}</p>}
      </Subscribe>
      <button type="submit" disabled={submission.status === "submitting"}>Create invoice</button>
      <p role="status">{submission.status === "succeeded" && submission.result}</p>
    </form>
  );
}
