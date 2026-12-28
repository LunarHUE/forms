import { type CheckboxFieldView, checkboxProps, type SelectFieldView, textProps, type TextFieldView } from "@lunarhue/forms-react";
import * as ui from "../../app/components/fields";

// The shared controls set their own ARIA attributes from `id` and `error`. A nested field's key
// is only the last part of its path, so give those a `name`.

interface TextFieldProps extends Omit<ui.TextFieldProps, "error"> {
  readonly field: TextFieldView;
}

export const TextField = ({ field, name = field.handle.key, ...props }: TextFieldProps) => (
  <ui.TextField {...props} {...textProps(field)} name={name} error={field.errors[0]?.message} />
);

export const MoneyField = ({ field, name = field.handle.key, ...props }: Omit<TextFieldProps, "prefix" | "type" | "inputMode">) => (
  <ui.MoneyField {...props} {...textProps(field)} name={name} error={field.errors[0]?.message} />
);

interface TextAreaFieldProps extends Omit<ui.TextAreaFieldProps, "error"> {
  readonly field: TextFieldView;
}

export const TextAreaField = ({ field, name = field.handle.key, ...props }: TextAreaFieldProps) => (
  <ui.TextAreaField {...props} {...textProps(field)} name={name} error={field.errors[0]?.message} />
);

interface CheckboxFieldProps extends Omit<ui.CheckboxFieldProps, "error"> {
  readonly field: CheckboxFieldView;
}

export const CheckboxField = ({ field, name = field.handle.key, ...props }: CheckboxFieldProps) => (
  <ui.CheckboxField {...props} {...checkboxProps(field)} name={name} error={field.errors[0]?.message} />
);

interface SelectFieldProps<T extends string> extends Omit<ui.SelectFieldProps, "error" | "options" | "placeholder"> {
  readonly field: SelectFieldView<T>;
  /** Every value the user can pick. Include one for an empty value if the field takes it. */
  readonly options: readonly { readonly value: NoInfer<T>; readonly label: string }[];
  /** Runs once the field has the value. */
  readonly onSelected?: (value: T) => void;
}

/** Render it in `form.Field`. `withUI` would fix `T` for the whole app. */
export const SelectField = <T extends string>({
  field, name = field.handle.key, options, onSelected, ...props
}: SelectFieldProps<T>) => (
  <ui.SelectField
    {...props}
    id={field.id}
    name={name}
    options={options}
    error={field.errors[0]?.message}
    value={field.value}
    onChange={({ target }) => {
      const option = options.find(({ value }) => value === target.value);
      if (!option) return;
      field.setValue(option.value);
      onSelected?.(option.value);
    }}
    onBlur={() => (field.handleBlur ? field.handleBlur() : field.setTouched())}
  />
);
