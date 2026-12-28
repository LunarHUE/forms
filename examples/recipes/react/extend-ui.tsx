// Add a component to a shared UI kit, and use the kit's components from the form.
import {
  type AnyMountedForm,
  createFormUI,
  define,
  extendFormUI,
  field,
  handleSubmit,
  pipe,
  type TextFieldView,
  textProps,
  useForm,
  useSubmitStatus,
  withFields,
  withUI,
} from "@lunarhue/forms-react";

function TextField({ field: text, label }: { readonly field: TextFieldView; readonly label: string }) {
  return <label>{label} <input {...textProps(text)} /></label>;
}

function SubmitButton({ form, label }: { readonly form: Pick<AnyMountedForm, "status">; readonly label: string }) {
  const { status } = useSubmitStatus(form);
  return <button type="submit" disabled={status === "submitting"}>{label}</button>;
}

const baseUI = createFormUI({ fields: { TextField } });
// A component with a name that baseUI already has would replace that one.
const appUI = extendFormUI(baseUI, { components: { SubmitButton } });

const defineForm = pipe(define, withFields, withUI(appUI));

const contact = defineForm({
  fields: { name: field("") },
  onSubmit: (values) => console.log(values),
});

export default function Contact() {
  const form = useForm(contact);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.TextField name="name" label="Name" />
      <form.SubmitButton label="Save" />
    </form>
  );
}
