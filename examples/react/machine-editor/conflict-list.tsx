import type { Conflict } from "./conflicts.js";

interface Props {
  readonly conflicts: readonly Conflict[];
  readonly onSettle: (conflict: Conflict, choice: "mine" | "theirs") => void;
}

export function ConflictList({ conflicts, onSettle }: Props) {
  if (conflicts.length === 0) return null;
  return (
    <section aria-label="Conflicts">
      <p role="alert">The server changed values that you edited too. Choose which to keep before you go on.</p>
      <ul>
        {conflicts.map((conflict) => (
          <li key={conflict.path.join("/")}>
            <p>{conflict.name}</p>
            <p>Yours: {conflict.mine}</p>
            <p>Server: {conflict.theirs}</p>
            <button type="button" aria-label={`Keep my ${conflict.name}`} onClick={() => onSettle(conflict, "mine")}>Keep mine</button>
            <button type="button" aria-label={`Use the server's ${conflict.name}`} onClick={() => onSettle(conflict, "theirs")}>Use server's</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
