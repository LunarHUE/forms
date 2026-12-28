import type { CheckPart } from "../internal/form-state.js";
import type { ValidateTiming } from "../validator.js";

/** An id for each start of `path`, from the empty one to the whole. */
const startsOf = (path: readonly PropertyKey[]): readonly string[] => {
  let id = "";
  return [id, ...path.map((segment) => (id += JSON.stringify(String(segment))))];
};

/**
 * Returns a function that tells whether the issues at a path show, in a field that has `parts` in
 * the record. It returns undefined for a path that is neither shown nor around a part that is,
 * whose checks can't say anything about them.
 */
export function partFinder(parts: readonly CheckPart[]): (path: readonly PropertyKey[]) => boolean | undefined {
  /** Whether a part shows, by the id of its path. */
  const known = new Map<string | undefined, boolean>();
  const shown: (readonly string[])[] = [];
  for (const { path, waits } of parts) {
    const ids = startsOf(path());
    known.set(ids[ids.length - 1], !waits);
    if (!waits) shown.push(ids);
  }
  const around = new Set<string | undefined>(shown.flat());
  // In a field that had its whole first check, only what is in a new row is recorded. Otherwise some part is in none.
  const whole = shown.every((ids) => ids.some((id) => known.get(id) === false));
  return (path) => {
    const ids = startsOf(path);
    // The innermost part decides, so a new row waits inside an array that shows, and its blurred field shows.
    const shows = ids.reduce((outer, id) => known.get(id) ?? outer, whole);
    return shows || (around.has(ids[path.length]) ? false : undefined);
  };
}

/**
 * The parts of a field after a blur of `part`, or before an edit of it with `edited`, or before it is
 * added when it `waits`. Undefined when they stay as they are. `whole` says that the field had a first check.
 */
export function nextParts(part: CheckPart, parts: readonly CheckPart[], on: ValidateTiming, whole: boolean, edited?: boolean): readonly CheckPart[] | undefined {
  // Before the array's first check nothing in it shows. With `"input"`, adding the row is that check.
  if (part.waits) return whole || on === "input" ? [...parts, part] : undefined;
  // Every edit of a row's field asks, so the common answer comes first.
  if (on === "blur" ? edited : parts.length === 0) return undefined;
  const path = part.path();
  // Without a first check of the field there are no parts to look at.
  const shows = whole && partFinder(parts)(path);
  // As for a top-level field, a blur of an array also checks its new rows with `"blur"`, and not under another `on`.
  const kept = parts.filter((other) => {
    const inside = other.path();
    return on !== "blur" || inside.length <= path.length || !path.every((segment, at) => segment === inside[at]);
  });
  if (shows) return kept.length < parts.length ? kept : undefined;
  return [...kept, part];
}
