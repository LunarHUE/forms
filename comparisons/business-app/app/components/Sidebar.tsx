import type { Pages } from "../App";
import { hrefFor, type PageId, PAGES } from "../navigation";
import { session } from "../session";
import { useStore } from "../store";

interface SidebarProps {
  readonly pages: Pages;
  readonly current: PageId | undefined;
}

export function Sidebar({ pages, current }: SidebarProps) {
  const user = useStore(session);
  return (
    <div className="sidebar">
      <a className="brand" href={hrefFor()}>Daybook</a>
      <nav aria-label="Main">
        {(["Sales", "Records", "Settings"] as const).map((group) => {
          const links = PAGES.filter((page) => page.group === group && pages[page.id]);
          return links.length > 0 && (
            <div key={group}>
              <h2>{group}</h2>
              <ul>
                {links.map(({ id, title }) => (
                  <li key={id}>
                    <a href={hrefFor(id)} aria-current={id === current ? "page" : undefined}>{title}</a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="user">
        {user ? (
          <>
            <p>
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </p>
            <button type="button" onClick={() => session.set(undefined)}>Sign out</button>
          </>
        ) : (
          pages.login && <a href={hrefFor("login")}>Sign in</a>
        )}
      </div>
    </div>
  );
}
