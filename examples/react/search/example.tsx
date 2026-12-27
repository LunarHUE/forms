import { handleFormData, parseForm, text } from "@lunarhue/forms-core/native";
import { useId, useState } from "react";
import { type Article, searchArticles } from "./articles.js";

const parseSearch = parseForm({ q: text(), scope: text("all") });

export function Example() {
  const id = useId();
  const [results, setResults] = useState<readonly Article[]>();

  return (
    <>
      <form role="search" onSubmit={handleFormData((data) => setResults(searchArticles(parseSearch(data))))}>
        <label htmlFor={id}>Search help articles</label>
        <input id={id} name="q" type="search" required />
        <button type="submit" name="scope" value="all">Search</button>
        <button type="submit" name="scope" value="titles">Search titles only</button>
      </form>
      <p role="status">{results && `Articles found: ${results.length}`}</p>
      <ul>
        {results?.map(({ slug, title, summary }) => (
          <li key={slug}>
            <a href={`/help/${slug}`}>{title}</a>
            <p>{summary}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
