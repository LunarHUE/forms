import type { Pages } from "../App";
import { hrefFor, PAGES } from "../navigation";

export function Overview({ pages }: { readonly pages: Pages }) {
  const available = PAGES.filter(({ id }) => id !== "login" && pages[id]);
  if (available.length === 0) return <p>This build has no forms yet.</p>;
  return (
    <ul className="index">
      {available.map(({ id, title, description }) => (
        <li key={id}>
          <a href={hrefFor(id)}>{title}</a>
          <span>{description}</span>
        </li>
      ))}
    </ul>
  );
}
