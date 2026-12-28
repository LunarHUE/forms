import { indexTitle, type Pages, scenarioAt, scenarios } from "@lunarhue/forms-e2e/contract";
import { Dynamic } from "@solidjs/web";
import { type Component, For, Show } from "solid-js";
import { MaskedPage } from "./pages/masked.js";
import { NestedPage } from "./pages/nested.js";
import { RowsPage } from "./pages/rows.js";
import { StandalonePage } from "./pages/standalone.js";
import { SubmissionPage } from "./pages/submission.js";

const pages: Pages<Component> = {
  standalone: StandalonePage,
  submission: SubmissionPage,
  rows: RowsPage,
  masked: MaskedPage,
  nested: NestedPage,
};

interface AppProps {
  readonly path: string;
}

/** The page for `path`: a scenario, or the index of them all. */
export function App(props: AppProps) {
  return (
    <Show
      when={scenarioAt(props.path)}
      fallback={
        <main>
          <h1>{indexTitle}</h1>
          <ul>
            <For each={scenarios}>
              {(entry) => (
                <li>
                  <a href={entry.route}>{entry.title}</a>
                </li>
              )}
            </For>
          </ul>
        </main>
      }
    >
      {(scenario) => (
        <main>
          <h1>{scenario().title}</h1>
          <Dynamic component={pages[scenario().id]} />
        </main>
      )}
    </Show>
  );
}
