export interface Post {
  title: string;
  body: string;
}

export interface SaveIntent {
  action: "draft" | "publish";
}

/** Stands in for a server's published posts. A page load empties it. */
const published = new Map<string, Post>();

export const loadPost = (id: string): Post => published.get(id) ?? { title: "", body: "" };

/** A real one would send the signal to `fetch`. */
export async function savePost(id: string, post: Post, { action }: SaveIntent, signal: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 600));
  signal.throwIfAborted();
  if (action === "publish") published.set(id, post);
  console.info(action, id, post);
}
