import { handleFormData, parseForm, text } from "@lunarhue/forms-core/native";
import { createSignal, createUniqueId, For, Show } from "solid-js";
import { type Article, searchArticles } from "./articles.js";

const parseSearch = parseForm({ q: text(), scope: text("all") });

export function Example() {
  const id = createUniqueId();
  const [results, setResults] = createSignal<readonly Article[]>();

  return (
    <>
      <form role="search" onSubmit={handleFormData((data) => setResults(searchArticles(parseSearch(data))))}>
        <label for={id}>Search help articles</label>
        <input id={id} name="q" type="search" required />
        <button type="submit" name="scope" value="all">Search</button>
        <button type="submit" name="scope" value="titles">Search titles only</button>
      </form>
      <p role="status">
        <Show when={results()}>{(found) => `Articles found: ${found().length}`}</Show>
      </p>
      <ul>
        <For each={results()}>
          {(article) => (
            <li>
              <a href={`/help/${article.slug}`}>{article.title}</a>
              <p>{article.summary}</p>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
