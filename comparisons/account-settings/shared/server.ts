export interface Account {
  readonly profile: { readonly name: string; readonly email: string };
  readonly address: { readonly street: string; readonly city: string; readonly postcode: string };
}

/** What the server has when the page opens. */
export const account: Account = {
  profile: { name: "Ada Lovelace", email: "ada@example.com" },
  address: { street: "12 Example Street", city: "London", postcode: "N1 1AA" },
};

/** Stands in for a save request. It accepts every account. */
export async function saveAccount(_account: Account): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 400));
}
