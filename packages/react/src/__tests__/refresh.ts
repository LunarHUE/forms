// What Fast Refresh does to a page, without the package bundlers use for it.
// React hands its refresh calls to the DevTools hook once, as `react-dom`
// loads, so setup.tsx imports this file before anything that imports that.

type Component = (props: never) => unknown;

interface Family {
  current: Component;
}

/** What `react-dom` passes to `inject` in development. */
interface Renderer {
  setRefreshHandler(this: void, handler: (type: unknown) => Family | undefined): void;
  scheduleRefresh(this: void, root: unknown, update: { readonly staleFamilies: Set<Family>; readonly updatedFamilies: Set<Family> }): void;
}

const renderers: Renderer[] = [];
const roots = new Set<unknown>();

Object.assign(globalThis, {
  __REACT_DEVTOOLS_GLOBAL_HOOK__: {
    supportsFiber: true,
    inject: (renderer: Renderer) => renderers.push(renderer),
    onCommitFiberRoot: (_id: number, root: unknown) => void roots.add(root),
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
  },
});

/**
 * Swaps `before` for `after` in every mounted tree, as an edit that keeps a
 * component's hooks does. React keeps the state and runs all its effects again.
 * Call it in `act`.
 */
export function refresh(before: Component, after: Component): void {
  if (renderers.length === 0) throw new Error("React loaded before its refresh hook.");
  const family: Family = { current: after };
  for (const { setRefreshHandler, scheduleRefresh } of renderers) {
    setRefreshHandler((type) => (type === before || type === after ? family : undefined));
    for (const root of roots) scheduleRefresh(root, { staleFamilies: new Set(), updatedFamilies: new Set([family]) });
  }
}

/** Forgets the trees and families of earlier tests. */
export function resetRefresh(): void {
  roots.clear();
  for (const { setRefreshHandler } of renderers) setRefreshHandler(() => undefined);
}
