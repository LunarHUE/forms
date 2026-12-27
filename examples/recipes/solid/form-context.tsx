// Read a form in nested components without passing it down as a prop.
import {
  createForm,
  define,
  field,
  FormProvider,
  handleSubmit,
  pipe,
  textProps,
  useFormContext,
  withFields,
} from "@lunarhue/forms-solid";

const defineForm = pipe(define, withFields);

const shipping = defineForm({
  fields: { name: field(""), city: field("") },
  onSubmit: (values) => console.log(values),
});

function Address() {
  // The definition gives the form its types. This throws if the closest form has another definition.
  const form = useFormContext(shipping);
  return (
    <label>
      City
      <form.Field name="city">{(city) => <input {...textProps(city)} />}</form.Field>
    </label>
  );
}

export default function Shipping() {
  const form = createForm(shipping);
  return (
    <FormProvider form={form}>
      <form onSubmit={handleSubmit(form)}>
        <label>
          Name
          <form.Field name="name">{(name) => <input {...textProps(name)} />}</form.Field>
        </label>
        <Address />
        <button type="submit">Save</button>
      </form>
    </FormProvider>
  );
}
