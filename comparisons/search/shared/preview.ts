/**
 * Stands in for the server, since the docs are static files. The form still
 * submits with GET and the browser still loads the new URL. This script then
 * passes that URL to the version's `GET` and shows the page it returns.
 */
export async function preview(get: (request: Request) => Response) {
  const response = get(new Request(location.href));
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  document.title = page.title;
  document.body.replaceChildren(...page.body.childNodes);
}
