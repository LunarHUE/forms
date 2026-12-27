/** A form as its probe reads it: its state now, and a call after each change. */
export interface ProbeSource {
  get(): unknown;
  subscribe(listener: () => void): () => void;
}

/**
 * Writes the source's state into `element` as JSON, now and after every
 * change, until the returned function is called. Every app starts it after
 * hydration, so the probe is empty in the server HTML and filled once the
 * page is live.
 */
export function startSourceProbe(element: Element, source: ProbeSource): () => void {
  const write = (): void => {
    element.textContent = JSON.stringify(source.get(), null, 2);
  };
  write();
  return source.subscribe(write);
}
