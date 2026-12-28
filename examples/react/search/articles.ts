export interface Article {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
}

const articles: readonly Article[] = [
  { slug: "reset-password", title: "Reset your password", summary: "Request a new link from the sign-in page." },
  { slug: "invite-teammates", title: "Invite teammates", summary: "Send invitations and choose what each person can edit." },
  { slug: "export-invoices", title: "Export invoices", summary: "Download billing records as PDF or CSV." },
  { slug: "change-plan", title: "Change your plan", summary: "Move between plans. Billing adjusts on the next invoice." },
];

export function searchArticles({ q, scope }: { readonly q: string; readonly scope: string }) {
  const query = q.trim().toLowerCase();
  return articles.filter(({ title, summary }) =>
    (scope === "titles" ? title : `${title} ${summary}`).toLowerCase().includes(query),
  );
}
