export interface Post {
  title: string;
  body: string;
}

export interface SaveIntent {
  action: "draft" | "publish";
}

/** Stands in for a server. A real one would send the signal to `fetch`. */
export async function savePost(post: Post, { action }: SaveIntent, signal: AbortSignal): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 600));
  signal.throwIfAborted();
  console.info(action, post);
}
