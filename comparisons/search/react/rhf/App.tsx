import { useForm } from "react-hook-form";
import { type SearchFormProps, TrailSearch, type Values } from "../../shared/client";
import { levels } from "../../shared/trails";

function SearchForm({ values, onSearch }: SearchFormProps) {
  const { register, handleSubmit } = useForm<Values>({ defaultValues: values });

  return (
    <form role="search" autoComplete="off" onSubmit={handleSubmit(onSearch)}>
      <div>
        <label htmlFor="q">Trail or place</label>
        <input {...register("q")} id="q" type="search" />
      </div>
      <fieldset>
        <legend>Level</legend>
        {levels.map((name) => (
          <label key={name}>
            <input {...register("level")} type="checkbox" value={name} /> {name}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="max-km">Longest distance in km</label>
        <input {...register("maxKm")} id="max-km" type="number" min="1" step="1" />
      </div>
      <label><input {...register("dogs")} type="checkbox" /> Dogs allowed</label>
      <button type="submit">Search</button>
    </form>
  );
}

export default function App() {
  return <TrailSearch form={SearchForm} />;
}
