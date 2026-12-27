import { For, Show } from "solid-js";
import type { Conflict } from "./conflicts.js";

interface Props {
  readonly conflicts: readonly Conflict[];
  readonly onSettle: (conflict: Conflict, choice: "mine" | "theirs") => void;
}

export function ConflictList(props: Props) {
  return (
    <Show when={props.conflicts.length > 0}>
      <section aria-label="Conflicts">
        <p role="alert">The server changed values that you edited too. Choose which to keep before you go on.</p>
        <ul>
          <For each={props.conflicts}>
            {(conflict) => (
              <li>
                <p>{conflict.name}</p>
                <p>Yours: {conflict.mine}</p>
                <p>Server: {conflict.theirs}</p>
                <button type="button" aria-label={`Keep my ${conflict.name}`} onClick={() => props.onSettle(conflict, "mine")}>Keep mine</button>
                <button type="button" aria-label={`Use the server's ${conflict.name}`} onClick={() => props.onSettle(conflict, "theirs")}>Use server's</button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
