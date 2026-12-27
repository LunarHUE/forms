import { useEffect } from "react";

/** Commit counts by component name, filled in by `useCommits`. */
export type Commits = Map<string, number>;

/**
 * Counts the commits of the calling component. It counts in an effect, which
 * runs once per committed render, so render itself stays pure for the Compiler.
 * StrictMode runs mount effects twice, so tests read counts after a reset.
 */
export function useCommits(commits: Commits, name: string): void {
  useEffect(() => {
    commits.set(name, (commits.get(name) ?? 0) + 1);
  });
}

/** Resolves after pending promise callbacks, such as a submit's, have run. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
