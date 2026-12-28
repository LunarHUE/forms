// Add a component to a shared UI kit, and use the kit's components from the form.
import {
  type AnyMountedForm,
  createForm,
  createFormUI,
  define,
  extendFormUI,
  field,
  handleSubmit,
  pipe,
  type TextFieldView,
  textProps,
  withFields,
  withUI,
} from "@lunarhue/forms-solid";

function TextField(props: { readonly field: TextFieldView; readonly label: string }) {
  return <label>{props.label} <input {...textProps(props.field)} /></label>;
}

function SubmitButton(props: { readonly form: Pick<AnyMountedForm, "status">; readonly label: string }) {
  return <button type="submit" disabled={props.form.status().status === "submitting"}>{props.label}</button>;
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
  const form = createForm(contact);
  return (
    <form onSubmit={handleSubmit(form)}>
      <form.TextField name="name" label="Name" />
      <form.SubmitButton label="Save" />
    </form>
  );
}
