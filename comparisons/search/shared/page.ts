import { type Filters, findTrails, levels } from "./trails";

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * The whole page: a GET form filled in from the filters, then the trails that
 * match. `autocomplete="off"` stops the browser from putting newer text back
 * into the inputs when it reloads this page for Back.
 */
export function renderPage(filters: Filters): string {
  const found = findTrails(filters);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Find a trail</title>
    <link rel="stylesheet" href="./styles.css">
  </head>
  <body>
    <main>
      <form method="get" role="search" autocomplete="off">
        <div>
          <label for="q">Trail or place</label>
          <input id="q" name="q" type="search" value="${escape(filters.q)}">
        </div>
        <fieldset>
          <legend>Level</legend>
          ${levels
            .map(
              (level) =>
                `<label><input name="level" type="checkbox" value="${level}"${filters.level.includes(level) ? " checked" : ""}> ${level}</label>`,
            )
            .join("\n          ")}
        </fieldset>
        <div>
          <label for="max-km">Longest distance in km</label>
          <input id="max-km" name="maxKm" type="number" min="1" step="1" value="${filters.maxKm ?? ""}">
        </div>
        <label><input name="dogs" type="checkbox"${filters.dogs ? " checked" : ""}> Dogs allowed</label>
        <button type="submit">Search</button>
      </form>
      <p role="status">${found.length} ${found.length === 1 ? "trail" : "trails"}</p>
      <ul aria-label="Trails">
        ${found
          .map(({ name, place, level, km }) => `<li><strong>${name}</strong> ${place}, ${level}, ${km} km</li>`)
          .join("\n        ")}
      </ul>
    </main>
  </body>
</html>
`;
}
