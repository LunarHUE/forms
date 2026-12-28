import type { ReactNode } from "react";
import { hrefFor } from "../navigation";

export function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <main className="auth">
      <a className="brand" href={hrefFor()}>Daybook</a>
      <div className="auth-sheet">{children}</div>
      <p className="muted">This is a demo. Any password works.</p>
    </main>
  );
}
