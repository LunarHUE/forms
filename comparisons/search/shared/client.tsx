import { type ComponentType, useEffect, useState } from "react";
import { type Filters, findTrails, levels } from "./trails";

/** What the inputs hold. The distance is text until the search runs. */
export interface Values {
  readonly q: string;
  readonly level: string[];
  readonly maxKm: string;
  readonly dogs: boolean;
}

export interface SearchFormProps {
  readonly values: Values;
  readonly onSearch: (values: Values) => void;
}

function readUrl(): Filters {
  const params = new URLSearchParams(location.search);
  const maxKm = params.get("maxKm") ?? "";
  const whole = /^[+-]?\d+$/.test(maxKm) && Number.isSafeInteger(Number(maxKm));
  return {
    q: params.get("q") ?? "",
    level: params.getAll("level"),
    maxKm: whole ? Number(maxKm) : undefined,
    dogs: params.has("dogs"),
  };
}

/** The query string the browser would write for the same form. */
function toQuery({ q, level, maxKm, dogs }: Values) {
  const params = new URLSearchParams({ q });
  for (const name of levels) if (level.includes(name)) params.append("level", name);
  params.set("maxKm", maxKm);
  if (dogs) params.set("dogs", "on");
  return "?" + params;
}

/** Keeps the search in the URL and lists the trails. Each version supplies the form. */
export function TrailSearch({ form: Form }: { readonly form: ComponentType<SearchFormProps> }) {
  const [filters, setFilters] = useState(readUrl);
  const [visit, setVisit] = useState(0);

  useEffect(() => {
    const onPopState = () => {
      setFilters(readUrl());
      // Back and Forward mount a new form with the values of that URL.
      setVisit((count) => count + 1);
    };
    addEventListener("popstate", onPopState);
    return () => removeEventListener("popstate", onPopState);
  }, []);

  const search = (values: Values) => {
    history.pushState(null, "", toQuery(values));
    setFilters(readUrl());
  };

  const values: Values = {
    q: filters.q,
    level: levels.filter((name) => filters.level.includes(name)),
    maxKm: String(filters.maxKm ?? ""),
    dogs: filters.dogs,
  };
  const found = findTrails(filters);

  return (
    <main>
      <Form key={visit} values={values} onSearch={search} />
      <p role="status">{found.length} {found.length === 1 ? "trail" : "trails"}</p>
      <ul aria-label="Trails">
        {found.map(({ name, place, level, km }) => (
          <li key={name}><strong>{name}</strong> {place}, {level}, {km} km</li>
        ))}
      </ul>
    </main>
  );
}
