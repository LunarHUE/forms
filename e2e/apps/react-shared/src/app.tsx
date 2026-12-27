import { indexTitle, type Pages, scenarioAt, scenarios } from "@lunarhue/forms-e2e/contract";
import type { ComponentType } from "react";
import { MaskedPage } from "./pages/masked.js";
import { NestedPage } from "./pages/nested.js";
import { RowsPage } from "./pages/rows.js";
import { StandalonePage } from "./pages/standalone.js";
import { SubmissionPage } from "./pages/submission.js";

const pages: Pages<ComponentType> = {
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
export function App({ path }: AppProps) {
  const scenario = scenarioAt(path);
  if (scenario === undefined) {
    return (
      <main>
        <h1>{indexTitle}</h1>
        <ul>
          {scenarios.map((entry) => (
            <li key={entry.id}>
              <a href={entry.route}>{entry.title}</a>
            </li>
          ))}
        </ul>
      </main>
    );
  }
  const Page = pages[scenario.id];
  return (
    <main>
      <h1>{scenario.title}</h1>
      <Page />
    </main>
  );
}
