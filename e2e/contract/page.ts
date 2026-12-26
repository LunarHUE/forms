import { scenarios } from "./scenarios.js";

/** What an app's server entry renders for one path. The shared server wraps it in the document. */
export interface RenderedPage {
  readonly status: number;
  /** Markup for the document's head, such as Solid's hydration script. */
  readonly head: string;
  /** The app's markup, put inside the element with id `appElementId`. */
  readonly body: string;
}

/** What every app's server entry exports as `render`. */
export type RenderPage = (path: string) => RenderedPage;

/** The id of the element each app renders into and hydrates. */
export const appElementId = "app";

/**
 * The query parameter that gives a page a second root with the same content.
 * `/standalone?later` hydrates it on `hydrateLaterEvent`, and
 * `/standalone?later=together` in the same task as the first.
 */
export const laterParam = "later";

/** The parameter's value that hydrates both roots in one task. */
export const hydrateTogether = "together";

/** The id of that second root's element. */
export const laterElementId = "later";

/** The event on `document` that hydrates the second root. Until then that root is server HTML. */
export const hydrateLaterEvent = "e2e:hydrate-later";

/** Hydrates the page's roots with `hydrate`: the app's at once, and a second one when the page's URL says. */
export function hydrateRoots(hydrate: (container: Element) => void): void {
  const container = document.getElementById(appElementId);
  if (container === null) throw new Error(`No #${appElementId} element.`);
  hydrate(container);
  const later = document.getElementById(laterElementId);
  if (later === null) return;
  if (new URLSearchParams(location.search).get(laterParam) === hydrateTogether) hydrate(later);
  else document.addEventListener(hydrateLaterEvent, () => hydrate(later), { once: true });
}

/** Where each app's client build puts its entry, under `dist/client`. */
export const clientEntry = "assets/client.js";

/** The status for a path: 200 for the index and every scenario, 404 for anything else. */
export const statusFor = (path: string): number =>
  path === "/" || scenarios.some((entry) => entry.route === path) ? 200 : 404;

/** Test ids of the elements every scenario page has. */
export const testIds = {
  /** The state probe, filled once the page is live. */
  probe: "probe",
  /** A render counter. A field's counter id is the field's dotted name. */
  renders: (id: string): string => `renders-${id}`,
};

/** The heading of the index page. */
export const indexTitle = "Forms end-to-end";
