import { Field, handleSubmit, useForm } from "@formisch/react";
import * as v from "valibot";
import { type SearchFormProps, TrailSearch } from "../../shared/client";
import { levels } from "../../shared/trails";

const schema = v.object({
  q: v.string(),
  level: v.array(v.string()),
  maxKm: v.string(),
  dogs: v.boolean(),
});

function SearchForm({ values, onSearch }: SearchFormProps) {
  const form = useForm({ schema, initialInput: values });

  // Formisch's own Form turns off the browser's check of the distance.
  return (
    <form role="search" autoComplete="off" onSubmit={handleSubmit(form, onSearch)}>
      <Field of={form} path={["q"]}>
        {({ props, input }) => (
          <div>
            <label htmlFor="q">Trail or place</label>
            <input {...props} id="q" type="search" value={input} />
          </div>
        )}
      </Field>
      <Field of={form} path={["level"]}>
        {({ props, input }) => (
          <fieldset>
            <legend>Level</legend>
            {levels.map((name) => (
              <label key={name}>
                <input {...props} type="checkbox" value={name} checked={input?.includes(name)} /> {name}
              </label>
            ))}
          </fieldset>
        )}
      </Field>
      <Field of={form} path={["maxKm"]}>
        {({ props, input }) => (
          <div>
            <label htmlFor="max-km">Longest distance in km</label>
            <input {...props} id="max-km" type="number" min="1" step="1" value={input} />
          </div>
        )}
      </Field>
      <Field of={form} path={["dogs"]}>
        {({ props, input }) => (
          <label><input {...props} type="checkbox" checked={input} /> Dogs allowed</label>
        )}
      </Field>
      <button type="submit">Search</button>
    </form>
  );
}

export default function App() {
  return <TrailSearch form={SearchForm} />;
}
