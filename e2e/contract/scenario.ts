/** What the server HTML of a scenario must show before any script runs. */
export interface ServerView {
  /** Inputs by their label, and the value each must have. */
  readonly values: Readonly<Record<string, string>>;
}

/** The part of a scenario every app and spec finds it by. */
export interface ScenarioInfo<I extends string> {
  readonly id: I;
  /** The path of its page, the same in every app. */
  readonly route: `/${I}`;
  /** The page's heading. */
  readonly title: string;
  /** What the server HTML must show. */
  readonly server: ServerView;
}

/** Starts a scenario's description. The id is kept as a literal type, so the scenario list can name each one. */
export function scenario<I extends string>(id: I, title: string, server: ServerView): ScenarioInfo<I> {
  return { id, route: `/${id}`, title, server };
}
