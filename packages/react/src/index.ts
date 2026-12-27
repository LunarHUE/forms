// Binds React to the form store in @lunarhue/forms-core.
export * from "@lunarhue/forms-core";
// Plugin types too, so declarations that tsc writes for a consumer name them
// through this package. Strict installs (pnpm, Bun isolated) hide core from it.
export type * from "@lunarhue/forms-core/plugins";
export { createForms, useDisabledErrors, useForm, useFormContext, useInvalidFields } from "./forms.js";
export { defineField } from "./field-type.js";
export type {
  FocusOnInvalid,
  FocusTarget,
  FormComponent,
  FormComponentProps,
  FormElementProps,
  FormInstance,
  FormMembers,
  FormOf,
  Forms,
  FormsOptions,
  FormStateComponent,
  FormStateProps,
  ReactFormDefinition,
  UnknownForm,
  UseFormOptions,
} from "./forms.js";
export type {
  BoundChoiceComponent,
  BoundField,
  BoundFieldComponent,
  FieldApi,
  FieldApiOf,
  FieldComponentMap,
  FieldType,
  ExactFieldApi,
  Fieldset,
  NamedFieldset,
  HandleOf,
  NoFields,
  // Stays public: declarations inferred from a bound field component, as
  // `typeof form.TextField`, name it as `OwnPropsOf<typeof TextField>`.
  OwnPropsOf,
  Scope,
  ScopeMembers,
  ValidateProp,
} from "./scope.js";
export type { ArrayPath, FieldPath, PathMaxDepth, ValueAt } from "./path.js";
export { useField, useFormState, useValidator } from "./field.js";
export { useFieldPending } from "./field-pending.js";
export { useFieldState } from "./field-state.js";
export { useRows } from "./rows.js";
export { useTextRef } from "./text-ref.js";
export { useWebSubmit } from "./web-submit.js";
export { Items, useItems } from "./items.js";
export type { ItemsProps } from "./items.js";
export type {
  HandleLike,
  IsEqual,
  SnapshotOf,
} from "./field.js";
export { errorId, useFieldRef } from "./input.js";
export { checkboxProps, inputProps, selectProps, textareaProps } from "./input-props.js";
export { checkboxGroupProps, radioProps } from "./choice-props.js";
export { numberPieces, numberProps, rangeProps } from "./number-props.js";
export type { NumberPieces } from "./number-props.js";
export { elementsOf, fieldOf, isFocused } from "./lookup.js";
export type { FieldPieces, TextSource } from "./pieces.js";
export type {
  BaseInputProps,
  CheckboxGroupInputProps,
  CheckboxInputProps,
  EmptyOption,
  FieldObjectLike,
  FieldRef,
  NumberInputProps,
  RadioInputProps,
  RangeInputProps,
  SelectProps,
  TextareaProps,
  TextInputOptions,
  TextInputProps,
  TextInputType,
} from "./input.js";
