import { checkboxProps, define, field, handleSubmit, pipe, textProps, useForm, withFields } from "@lunarhue/forms-react";
import { type SearchFormProps, TrailSearch } from "../../shared/client";
import { levels } from "../../shared/trails";

const defineForm = pipe(define, withFields);

const trailSearch = defineForm(({ values, onSearch }: SearchFormProps) => ({
  fields: {
    q: field(values.q),
    level: field(values.level),
    maxKm: field(values.maxKm),
    dogs: field(values.dogs),
  },
  onSubmit: onSearch,
}));

function SearchForm(props: SearchFormProps) {
  const form = useForm(trailSearch, props);

  return (
    <form role="search" autoComplete="off" onSubmit={handleSubmit(form)}>
      <form.Field name="q">
        {(q) => (
          <div>
            <label htmlFor={q.id}>Trail or place</label>
            <input {...textProps(q)} type="search" />
          </div>
        )}
      </form.Field>
      <form.Field name="level">
        {(level) => (
          <fieldset>
            <legend>Level</legend>
            {levels.map((name) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={level.value.includes(name)}
                  onChange={(event) =>
                    level.setValue(
                      event.target.checked ? [...level.value, name] : level.value.filter((other) => other !== name),
                    )
                  }
                />{" "}
                {name}
              </label>
            ))}
          </fieldset>
        )}
      </form.Field>
      <form.Field name="maxKm">
        {(maxKm) => (
          <div>
            <label htmlFor={maxKm.id}>Longest distance in km</label>
            <input {...textProps(maxKm)} type="number" min="1" step="1" />
          </div>
        )}
      </form.Field>
      <form.Field name="dogs">
        {(dogs) => <label><input {...checkboxProps(dogs)} /> Dogs allowed</label>}
      </form.Field>
      <button type="submit">Search</button>
    </form>
  );
}

export default function App() {
  return <TrailSearch form={SearchForm} />;
}
