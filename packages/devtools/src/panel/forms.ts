import type { FormEntry, Hook, MountedEntry } from "../hook.js";

/** A registered form as the panel lists it. */
export interface Listed {
  /** The hook's id for the entry. */
  readonly id: number;
  readonly entry: FormEntry;
  /**
   * The store's `id`, or `form 2` for the second form when the id is one an
   * adapter made up. An ordinal follows when two forms on the page share one.
   */
  readonly label: string;
}

/**
 * Whether `id` looks like one an adapter made up: React's `useId` (`:r0:`,
 * `«r0»`, `_R_2_`), the adapter's own counter on React 16 and 17 (`:f1:`),
 * and Solid's `createUniqueId` (`cl-3`, `0-0`, `00`).
 */
export const generatedId = (id: string): boolean => /^(:\w+:|«\w+»|_\w_\w+_|cl-\d+|[\d-]+)$/.test(id);

/** The hook's forms in the order they registered. */
export function listForms(hook: Hook): Listed[] {
  const names = [...hook.forms.values()].map((entry, index) => (generatedId(entry.store.id) ? `form ${index + 1}` : entry.store.id));
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return [...hook.forms].map(([id, entry], index) => {
    const name = names[index] ?? entry.store.id;
    if ((counts.get(name) ?? 0) < 2) return { id, entry, label: name };
    const ordinal = (seen.get(name) ?? 0) + 1;
    seen.set(name, ordinal);
    return { id, entry, label: `${name} #${ordinal}` };
  });
}

/** A connected 0.3 form as the panel lists it. */
export interface ListedMounted {
  /** The panel's own id for the entry. Negative, so it is never one of the hook's. */
  readonly id: number;
  readonly mounted: MountedEntry;
  readonly label: string;
}

/**
 * The number of each mounted form the panel has listed. The hook gives a form
 * a new id every time it connects, and this one stays, so a form that
 * reconnects keeps its label and its selection. Weak, so it keeps no form alive.
 */
const numbers = new WeakMap<MountedEntry, number>();
let count = 0;

/** The hook's connected 0.3 forms, by number. They have no id to name them by. */
export function listMounted(hook: Hook): ListedMounted[] {
  const listed = [...(hook.mounted?.values() ?? [])].map((mounted) => {
    const number = numbers.get(mounted) ?? ++count;
    numbers.set(mounted, number);
    // -1 is the panel's id for no form.
    return { id: -1 - number, mounted, label: `mounted form ${number}` };
  });
  // oxlint-disable-next-line unicorn/no-array-sort
  return listed.sort((a, b) => b.id - a.id);
}

/** True when the form has `dirty()`, so its snapshots have `dirty`. */
export const hasPlugin = (entry: FormEntry, name: string): boolean => entry.ctx.installed.some((plugin) => plugin.name === name);
