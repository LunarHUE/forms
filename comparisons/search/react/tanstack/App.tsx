import { useForm } from "@tanstack/react-form";
import { type SearchFormProps, TrailSearch } from "../../shared/client";
import { levels } from "../../shared/trails";

function SearchForm({ values, onSearch }: SearchFormProps) {
  const form = useForm({
    defaultValues: values,
    onSubmit: ({ value }) => onSearch(value),
  });

  return (
    <form
      role="search"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <form.Field name="q">
        {(field) => (
          <div>
            <label htmlFor={field.name}>Trail or place</label>
            <input
              id={field.name}
              type="search"
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="level">
        {(field) => (
          <fieldset>
            <legend>Level</legend>
            {levels.map((name) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={field.state.value.includes(name)}
                  onChange={(event) =>
                    field.handleChange((level) =>
                      event.target.checked ? [...level, name] : level.filter((other) => other !== name),
                    )
                  }
                  onBlur={field.handleBlur}
                />{" "}
                {name}
              </label>
            ))}
          </fieldset>
        )}
      </form.Field>
      <form.Field name="maxKm">
        {(field) => (
          <div>
            <label htmlFor={field.name}>Longest distance in km</label>
            <input
              id={field.name}
              type="number"
              min="1"
              step="1"
              value={field.state.value}
              onChange={(event) => field.handleChange(event.target.value)}
              onBlur={field.handleBlur}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="dogs">
        {(field) => (
          <label>
            <input
              type="checkbox"
              checked={field.state.value}
              onChange={(event) => field.handleChange(event.target.checked)}
              onBlur={field.handleBlur}
            />{" "}
            Dogs allowed
          </label>
        )}
      </form.Field>
      <button type="submit">Search</button>
    </form>
  );
}

export default function App() {
  return <TrailSearch form={SearchForm} />;
}
